import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v29：下界要塞、刷怪笼、烈焰人、战利品箱。在原版服务端进程里直接调（tools/vanilla/make-fortress-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   enn Structure、env StructureStart（i() 块、a() 包围盒）、enr StructurePiece（f() 盒子、i() 朝向、g() 第几块）、epu NetherFortressStructure、ept$X 各种块
 *   enf BoundingBox（h/i/j 最小 x/y/z，k/l/m 最大）、eds WorldgenRandom（a 装饰种子、b 地物种子）、dfp ChunkPos、dyu ChunkGenerator、edh RandomState、erq 模板管理器
 *   dfk BaseSpawner、dvr SpawnerBlockEntity（c() 取 dfk）、cli Blaze、cli$a 它的攻击、cpv SmallFireball、evx LootTable、dgu NaturalSpawner
 */
public class FortressDump extends PortalDump {
  /** 对象里返回这种类型、不要参数的那个方法 */
  static Object by(Object o, Class<?> type) throws Exception {
    for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass()) for (Method m : c.getDeclaredMethods())
      if (m.getParameterCount() == 0 && m.getReturnType() == type && !Modifier.isStatic(m.getModifiers())) {
        m.setAccessible(true);
        return m.invoke(o);
      }
    throw new RuntimeException(o.getClass() + " 没有返回 " + type + " 的方法");
  }

  static enn fortress;
  static jr<enn> holder;
  static ard nether;
  static dyu gen;
  static edh random;
  static kf registries;

  static void prepare(ard level) throws Exception {
    if (fortress != null) return;
    nether = srv.a(dgj.j);
    registries = nether.b().b();
    ke<enn> reg = registries.e(mc.aU);
    fortress = reg.a(akv.a("fortress"));
    holder = reg.e(fortress);
    ara source = (ara) by(nether, ara.class);
    gen = (dyu) by(source, dyu.class);
    random = (edh) by(source, edh.class);
  }

  /** 只看种子和区块，不看群系 */
  static env start(long seed, int cx, int cz) {
    return fortress.a(holder, dgj.j, registries, gen, gen.d(), random, nether.r(), seed, new dfp(cx, cz), 0, nether, b -> true);
  }
  static String box(enf b) { return b.h() + "," + b.i() + "," + b.j() + "," + b.k() + "," + b.l() + "," + b.m(); }

  static int fnv(int h, String s) {
    for (int i = 0; i < s.length(); i++) h = (h ^ s.charAt(i)) * 16777619;
    return h;
  }

  static List<bum> near(ard level, double x, double y, double z, double r) {
    List<bum> out = new ArrayList<>();
    for (Object o : level.a(bum.class, new faw(x - r, y - r, z - r, x + r, y + r, z + r))) out.add((bum) o);
    return out;
  }

  static void fort(ard level, String[] p, PrintWriter out) throws Exception {
    prepare(level);
    switch (p[0]) {
      case "layout" -> {
        // layout 名字 种子 区块x 区块z：由哪些块拼成
        env s = start(Long.parseLong(p[2]), Integer.parseInt(p[3]), Integer.parseInt(p[4]));
        StringBuilder b = new StringBuilder();
        for (enr q : s.i()) {
          String k = q.getClass().getName().replace("ept$", "");
          b.append(k.equals("q") ? "a" : k).append(",").append(box(q.f())).append(",").append(q.i().toString()).append(",").append(q.g());
          if (k.equals("b") || k.equals("h") || k.equals("j")) b.append(",").append(get(q.getClass(), "d", q));
          b.append(";");
        }
        out.println("layout\t" + p[1] + "\t" + b);
      }
      case "blocks" -> {
        // blocks 名字 种子 区块x 区块z 地形种子：整座放在一片高低不平的地上，每个区块一个指纹；箱子的位置、朝向、种子；刷怪笼
        long seed = Long.parseLong(p[2]);
        int terrain = Integer.parseInt(p[5]);
        env s = start(seed, Integer.parseInt(p[3]), Integer.parseInt(p[4]));
        enf b = s.a();
        int x0 = b.h() >> 4, x1 = b.k() >> 4, z0 = b.j() >> 4, z1 = b.m() >> 4;
        for (int cx = x0 - 1; cx <= x1 + 1; cx++) for (int cz = z0 - 1; cz <= z1 + 1; cz++) level.a(cx, cz);
        for (int x = x0 * 16; x < x1 * 16 + 16; x++) for (int z = z0 * 16; z < z1 * 16 + 16; z++) {
          level.a(new ji(x, 20 + hash(x >> 1, terrain, z >> 1, 40), z), parse(new String[] {"stone", "netherrack", "soul_sand"}[hash(x, terrain + 2, z, 3)]), 2 | 16);
          int k = hash(x, terrain + 1, z, 12);
          if (k < 6) level.a(new ji(x, 62 + hash(z, terrain, x, 14), z), parse(new String[] {"stone", "lava", "glowstone", "glass", "nether_brick_fence", "chest"}[k]), 2 | 16);
        }
        StringBuilder chests = new StringBuilder();
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          eds r = new eds(new edu(0L));
          long deco = r.a(seed, cx * 16, cz * 16);
          r.b(deco, 1, 7);
          // 原版的上下界是世界的：这里拿下界的 0..255
          s.a(level, level.b(), gen, r, new enf(cx * 16, 1, cz * 16, cx * 16 + 15, 255, cz * 16 + 15), new dfp(cx, cz));
        }
        StringBuilder o = new StringBuilder();
        List<ji> fences = new ArrayList<>();
        for (int x = x0 * 16; x < x1 * 16 + 16; x++) for (int z = z0 * 16; z < z1 * 16 + 16; z++) for (int y = 0; y < 90; y++) {
          ji at = new ji(x, y, z);
          dwy t = level.a_(at);
          if (t.a(djp.fJ)) fences.add(at);
          if (level.c_(at) instanceof duh c) chests.append(x + "," + y + "," + z + "," + str(t).replaceAll(".*facing=(\\w+).*", "$1") + "," + get(dvi.class, "m", c) + ";");
          if (level.c_(at) instanceof dvr c) chests.append(x + "," + y + "," + z + ",spawner," + c.c().a(new tq()).p("SpawnData").p("entity").l("id") + ";");
        }
        for (ji at : fences) level.a(at, djn.b(level.a_(at), (dgk) level, at), 2 | 16);
        PrintWriter full = System.getenv("FULL") == null ? null : new PrintWriter(System.getenv("FULL") + p[1] + ".txt");
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          int h = 0x811c9dc5, count = 0;
          for (int y = 0; y < 90; y++) for (int z = cz * 16; z < cz * 16 + 16; z++) for (int x = cx * 16; x < cx * 16 + 16; x++) {
            String t = str(level.a_(new ji(x, y, z)));
            if (t.endsWith("air")) continue;
            // 只看方块本身：别的状态（含水……）两边写法不一样
            t = t.replace("minecraft:", "").replaceAll("\\[.*\\]", "") + (t.contains("fence") || t.contains("stairs") ? t.replaceAll(".*?(\\[.*)", "$1") : "");
            h = fnv(h, x + "," + y + "," + z + "," + t + ";");
            count++;
            if (full != null) full.println(x + "," + y + "," + z + "," + t);
          }
          o.append(cx + "," + cz + "," + count + "," + Integer.toHexString(h) + ";");
        }
        if (full != null) full.close();
        for (int x = x0 * 16; x < x1 * 16 + 16; x++) for (int z = z0 * 16; z < z1 * 16 + 16; z++) for (int y = 89; y >= -60; y--) {
          ji at = new ji(x, y, z);
          // 地面上可能有村庄，只收走桩子
          if (y < 0 ? level.a_(at).a(djp.fI) : !level.a_(at).l()) level.a(at, parse("air"), 2 | 16);
        }
        out.println("blocks\t" + p[1] + "\t" + o + "\t" + chests);
      }
      case "starts" -> {
        // starts 名字 x0 z0 n：真的下界里，这一片格子（27×27 个区块一格）抽中的那个区块是什么结构的起点（会看群系、遗迹）
        int x0 = Integer.parseInt(p[2]), z0 = Integer.parseInt(p[3]), n = Integer.parseInt(p[4]);
        StringBuilder b = new StringBuilder();
        for (int gx = x0; gx < x0 + n; gx++) for (int gz = z0; gz < z0 + n; gz++) {
          eds q = new eds(new ecu(0L));
          q.a(nether.E(), gx, gz, 30084232);
          int cx = gx * 27 + q.a(23), cz = gz * 27 + q.a(23);
          dyt c = nether.a(cx, cz, dzu.d, true);
          for (Map.Entry<enn, env> e : c.g().entrySet()) if (e.getValue().b()) {
            String id = registries.e(mc.aU).b(e.getKey()).toString().replace("minecraft:", "");
            if (id.equals("fortress") || id.equals("bastion_remnant")) b.append(cx + "," + cz + "," + id + "," + e.getValue().i().size() + "," + box(e.getValue().a()) + ";");
          }
        }
        out.println("starts\t" + p[1] + "\t" + nether.E() + "\t" + b);
      }
      case "real" -> {
        // real 名字 cx cz：真的下界里生成好的一个区块（要塞和周围的地形、地物在一起），y 40..90，按调色板存
        int cx = Integer.parseInt(p[2]), cz = Integer.parseInt(p[3]);
        for (int x = cx - 1; x <= cx + 1; x++) for (int z = cz - 1; z <= cz + 1; z++) nether.d(x, z);
        // 区块开始被游戏刻处理时才会按邻居重算栅栏（LevelChunk.postProcessGeneration）
        nether.d(cx, cz).a(nether);
        List<String> palette = new ArrayList<>();
        StringBuilder b = new StringBuilder();
        for (int y = 40; y < 90; y++) for (int z = cz * 16; z < cz * 16 + 16; z++) for (int x = cx * 16; x < cx * 16 + 16; x++) {
          String t = str(nether.a_(new ji(x, y, z)));
          int i = palette.indexOf(t);
          if (i < 0) { i = palette.size(); palette.add(t); }
          b.append((char) (48 + i));
        }
        // 这几个高度上，这一列会刷哪张表里的怪
        StringBuilder m = new StringBuilder();
        Method mobs = null;
        for (Method q : dgu.class.getDeclaredMethods()) if (q.getReturnType() == bqx.class) mobs = q;
        mobs.setAccessible(true);
        for (int y = 44; y < 86; y += 3) for (int z = cz * 16 + 1; z < cz * 16 + 16; z += 5) for (int x = cx * 16 + 1; x < cx * 16 + 16; x += 5)
          m.append(((bqx<?>) mobs.invoke(null, nether, nether.b(), gen, bvl.a, new ji(x, y, z), null)).e().toString().contains("blaze") ? "F" : ".");
        out.println("real\t" + p[1] + "\t" + String.join(" ", palette) + "\t" + b + "\t" + m);
      }
      case "loot" -> {
        // loot 名字 表 种子：27 格的箱子里各是什么
        evx t = srv.bc().b(aku.a(mc.bg, akv.a("chests/" + p[2])));
        duh chest = new duh(new ji(8, -50, 8), parse("chest"));
                evv params = new evv.a(level).a(eym.f, new fbb(8.5, -49.5, 8.5)).a(eyl.c);
        t.a(chest, params, Long.parseLong(p[3]));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 27; i++) {
          cwq st = chest.a(i);
          if (st.f()) continue;
          b.append(i + "," + st.toString().replace("minecraft:", "").replaceAll("(\\d+) (.*)", "$2,$1") + ";");
        }
        out.println("loot\t" + p[1] + "\t" + b);
      }
      case "cage" -> {
        // cage 名字 刷什么 纸带 方块 玩家 已经有几只 tick 数 难度 天有多黑：每 tick 之后的 delay；刷出来的在哪
        ji at = new ji(8, -30, 8);
        build(level, p[4]);
        level.a(at, parse("spawner"), 2);
        dvr be = (dvr) level.c_(at);
        dfk cage = be.c();
        cage.a((but<?>) TYPES.get(p[2]), level, level.A, at);
        azh old = (azh) get(dgj.class, "A", level);
        stand(level, p[5], true);
        for (int i = 0; i < Integer.parseInt(p[6]); i++) {
          bvk m = mob(level, p[2], (4.8 + i * 1.1) + ",-34,12.5", "0.5");
          level.b(m);
        }
        srv.a(bsi.valueOf(p[8].toUpperCase()), true);
        put(dgj.class, "e", level, Integer.parseInt(p[9]));
        Set<bum> before = new HashSet<>(near(level, 8.5, -30, 8.5, 12));
        put(dgj.class, "A", level, Tape.of(p[3]));
        StringBuilder b = new StringBuilder();
        for (int t = 0; t < Integer.parseInt(p[7]); t++) {
          cage.a(level, at);
          b.append(get(dfk.class, "d", cage)).append(",");
        }
        put(dgj.class, "A", level, old);
        StringBuilder m = new StringBuilder();
        for (bum e : near(level, 8.5, -30, 8.5, 12)) if (!before.contains(e) && e instanceof bvk) m.append(r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + "," + r(e.dL()) + ";");
        for (bum e : near(level, 8.5, -30, 8.5, 20)) if (!(e instanceof coy)) e.at();
        srv.a(bsi.c, true);
        put(dgj.class, "e", level, 0);
        level.a(at, parse("air"), 2 | 16);
        unbuild(level, p[4]);
        ((List<?>) get(ard.class, "I", level)).clear();
        out.println("cage\t" + p[1] + "\t" + b + "\t" + m);
      }
      case "blaze" -> {
        // blaze 名字 它在哪 玩家在哪 纸带 tick 数 墙：攻击那个目标跑起来，每 tick 的状态和射出去的火球（它自己不动）
        build(level, p[6]);
        are pl = stand(level, p[3], false);
        cli e = (cli) mob(level, "blaze", p[2], p[4]);
        e.h((bvi) pl);
        Constructor<?> c = Class.forName("cli$a").getDeclaredConstructor(cli.class);
        c.setAccessible(true);
        ccg goal = (ccg) c.newInstance(e);
        StringBuilder b = new StringBuilder();
        if (goal.b()) goal.d();
        for (int t = 0; t < Integer.parseInt(p[5]); t++) {
          e.Q().a();
          goal.a();
          b.append(e.bY() ? "1" : "0");
          for (bum q : all(level, "small_fireball")) {
            fbb v = q.dy();
            b.append("[" + r(q.dA()) + "," + r(q.dC()) + "," + r(q.dG()) + "," + r(v.d) + "," + r(v.e) + "," + r(v.f) + "]");
            q.at();
          }
        }
        unbuild(level, p[6]);
        out.println("blaze\t" + p[1] + "\t" + b);
      }
      case "rise" -> {
        // rise 名字 它在哪 玩家在哪 纸带 一开始的竖直速度 tick 数：往上飞（customServerAiStep），每次之后的竖直速度
        are pl = stand(level, p[3], false);
        cli e = (cli) mob(level, "blaze", p[2], p[4]);
        e.h((bvi) pl);
        e.i(new fbb(0, d(p[5]), 0));
        Method m = cli.class.getDeclaredMethod("a", ard.class);
        m.setAccessible(true);
        StringBuilder b = new StringBuilder();
        for (int t = 0; t < Integer.parseInt(p[6]); t++) {
          m.invoke(e, level);
          b.append(r(e.dy().e)).append(",");
        }
        out.println("rise\t" + p[1] + "\t" + b);
      }
      case "fly" -> {
        // fly 名字 它在哪 速度 tick 数 方块：没有 AI 时怎么往下飘、摔不摔得疼、水里雨里疼不疼、岩浆里
        build(level, p[5]);
        cli e = (cli) mob(level, "blaze", p[2], "0.5");
        e.t(true);
        String[] v = p[3].split(",");
        e.i(new fbb(d(v[0]), d(v[1]), d(v[2])));
        StringBuilder b = new StringBuilder();
        for (int t = 0; t < Integer.parseInt(p[4]); t++) {
          tick(level, e);
          b.append(r(e.dC()) + "," + r(e.eD()) + ";");
        }
        unbuild(level, p[5]);
        out.println("fly\t" + p[1] + "\t" + b);
      }
      case "stats" -> {
        cli e = (cli) make(TYPES.get("blaze"), level);
        out.println("stats\t" + e.eV() + "\t" + e.h(bwq.c) + "\t" + e.h(bwq.v) + "\t" + e.h(bwq.m) + "\t" + get(bvk.class, "bN", e) + "\t" + e.bc() + "\t" + e.fr() + "\t" + e.cj());
      }
    }
  }

  public static void main(String[] a) throws Exception {
    List<String> lines = Files.readAllLines(Path.of(a[0]));
    PrintWriter out = new PrintWriter(a[1], "UTF-8");
    new Thread(() -> {
      try {
        net.minecraft.server.Main.main(new String[] {"--nogui"});
      } catch (Throwable t) {
        t.printStackTrace();
      }
    }).start();
    while (!Files.exists(Path.of("go"))) Thread.sleep(200);
    srv = (net.minecraft.server.MinecraftServer) server();
    ard level = srv.J();
    lines.add(0, "init");
    for (String line : lines) {
      String[] p = line.split(" ");
      CompletableFuture<Void> done = new CompletableFuture<>();
      srv.execute(() -> {
        try {
          if (p[0].equals("init")) init();
          else fort(level, p, out);
        } catch (Throwable t) {
          System.err.println("ERR " + line.substring(0, Math.min(200, line.length())));
          t.printStackTrace();
        }
        done.complete(null);
      });
      done.get();
    }
    out.close();
    System.out.println("MACHINE DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }
}
