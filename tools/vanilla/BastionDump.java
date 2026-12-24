import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v32：堡垒遗迹和拼零件的结构（jigsaw）。在原版服务端进程里直接调（tools/vanilla/make-bastion-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   enj PoolElementStructurePiece（b() 零件、c() 位置、a() 转了多少、d() 地面高度差）、eov StructurePoolElement、eor JigsawPlacement
 *   erp StructureTemplate、erl StructurePlaceSettings、dqf Rotation、djn.q 每个方块状态的编号
 */
public class BastionDump extends PiglinDump {
  static final Map<String, enn> KINDS = new HashMap<>();
  static final Map<String, jr<enn>> HOLDERS = new HashMap<>();

  static env start(String id, long seed, int cx, int cz) {
    ke<enn> reg = registries.e(mc.aU);
    enn s = KINDS.computeIfAbsent(id, k -> reg.a(akv.a(k)));
    return s.a(HOLDERS.computeIfAbsent(id, k -> reg.e(s)), dgj.j, registries, gen, gen.d(), random, nether.r(), seed, new dfp(cx, cz), 0, nether, b -> true);
  }
  /** 这一步里第几个（ChunkGenerator.applyBiomeDecoration 按注册表的顺序数） */
  static int index(String id) {
    int n = 0;
    for (Object o : registries.e(mc.aU)) {
      if (o == KINDS.get(id)) return n;
      if (((enn) o).c() == KINDS.get(id).c()) n++;
    }
    throw new RuntimeException(id);
  }
  static int step(String id) { return KINDS.get(id).c().ordinal(); }

  static void jig(ard level, String[] p, PrintWriter out) throws Exception {
    prepare(level);
    switch (p[0]) {
      case "lay" -> {
        // lay 名字 结构 种子 区块x 区块z：由哪些零件拼成（零件、位置、转了多少、盒子）
        env s = start(p[2], Long.parseLong(p[3]), Integer.parseInt(p[4]), Integer.parseInt(p[5]));
        StringBuilder b = new StringBuilder();
        for (enr q : s.i()) {
          enj j = (enj) q;
          b.append(j.b().toString().replaceAll("^(\\w+)\\[Left\\[(.*)\\]\\]$", "$2").replace("minecraft:", "")).append(",").append(j.c().u() + "," + j.c().v() + "," + j.c().w()).append(",").append(j.a().ordinal()).append(",").append(box(q.f())).append(";");
        }
        out.println("lay\t" + p[1] + "\t" + b);
      }
      case "fill" -> {
        // fill 名字 结构 种子 区块x 区块z 地形种子 auto [wet|calm]：整座放在一片乱七八糟的地形里，每个区块一个指纹；箱子、刷怪笼、生物
        long seed = Long.parseLong(p[3]);
        int terrain = Integer.parseInt(p[6]);
        env s = start(p[2], seed, Integer.parseInt(p[4]), Integer.parseInt(p[5]));
        enf b = s.a();
        int x0 = b.h() >> 4, x1 = b.k() >> 4, z0 = b.j() >> 4, z1 = b.m() >> 4, y1 = b.l() + 1;
        for (int cx = x0 - 1; cx <= x1 + 1; cx++) for (int cz = z0 - 1; cz <= z1 + 1; cz++) level.a(cx, cz);
        boolean wet = p.length > 8 && p[8].equals("wet"); // 岩浆碰到水会变，两样不能一起撒
        boolean dry = p.length > 8 && p[8].equals("calm"); // 模板自己带水：岩浆、会连的栅栏都不撒
        String[] junk = dry ? new String[] {"stone", "netherrack", "oak_log[axis=y]", "glowstone", "glass", "glass", "soul_sand", "stone"} : new String[] {"stone", "netherrack", wet ? "water" : "lava", wet ? "water" : "glowstone", "glass", wet ? "glass" : "nether_brick_fence", "soul_sand", wet ? "water" : "lava"};
        for (int x = x0 * 16; x < x1 * 16 + 16; x++) for (int z = z0 * 16; z < z1 * 16 + 16; z++) for (int y = b.i(); y < y1; y++) {
          int k = hash(x, terrain + y * 7, z, 24);
          if (k < 8) level.a(new ji(x, y, z), parse(junk[k]), 2 | 16);
        }
        // 生成地形时改方块总是算“改成了”（WorldGenRegion），活的世界里原来就一样的不算——模板的水放在水上，记不记成自己的水就差在这里
        dhh region = (dhh) java.lang.reflect.Proxy.newProxyInstance(dhh.class.getClassLoader(), new Class<?>[] {dhh.class}, (self, m, args) -> {
          Object v = m.invoke(level, args);
          return m.getReturnType() == boolean.class && args != null && args.length >= 3 && args[0] instanceof ji && args[1] instanceof dwy ? Boolean.TRUE : v;
        });
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          eds r = new eds(new edu(0L));
          long deco = r.a(seed, cx * 16, cz * 16);
          r.b(deco, index(p[2]), step(p[2]));
          s.a(region, level.b(), gen, r, new enf(cx * 16, 1, cz * 16, cx * 16 + 15, 255, cz * 16 + 15), new dfp(cx, cz));
        }
        StringBuilder things = new StringBuilder(), mobs = new StringBuilder(), o = new StringBuilder();
        PrintWriter full = System.getenv("FULL") == null ? null : new PrintWriter(System.getenv("FULL") + p[1] + ".txt");
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          int h = 0x811c9dc5, count = 0;
          for (int y = b.i() - 1; y <= y1; y++) for (int z = cz * 16; z < cz * 16 + 16; z++) for (int x = cx * 16; x < cx * 16 + 16; x++) {
            ji at = new ji(x, y, z);
            dwy st = level.a_(at);
            String t = str(st);
            if (level.c_(at) instanceof duh c) things.append(x + "," + y + "," + z + "," + String.valueOf(get(dvi.class, "l", c)).replaceAll(".*minecraft:(chests/[a-z_]+).*", "$1") + "," + get(dvi.class, "m", c) + ";");
            if (level.c_(at) instanceof dvr c) things.append(x + "," + y + "," + z + ",spawner," + c.c().a(new tq()).p("SpawnData").p("entity").l("id") + ";");
            if (t.endsWith("air")) continue;
            t = t.replace("minecraft:", "");
            if (wet && t.startsWith("lava")) t = "obsidian"; // 有的碰到了水，有的没有：都当黑曜石
            h = fnv(h, x + "," + y + "," + z + "," + t + ";");
            count++;
            if (full != null) full.println(x + "," + y + "," + z + "," + t);
          }
          o.append(cx + "," + cz + "," + count + "," + Integer.toHexString(h) + ";");
        }
        if (full != null) full.close();
        for (Object q : level.a(bum.class, new faw(x0 * 16, b.i() - 2, z0 * 16, x1 * 16 + 16, y1 + 3, z1 * 16 + 16))) {
          if (!(q instanceof bvk e)) continue;
          String id = TYPES.entrySet().stream().filter(x -> x.getValue() == e.aq()).findFirst().get().getKey();
          boolean calm = e instanceof cnm k ? !k.m() : e instanceof cng k ? !k.gt() : false;
          mobs.append(id + "," + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + "," + r(e.dL()) + "," + e.e_() + "," + text(e.eZ()) + "," + e.fZ() + "," + calm + ";");
        }
        for (Object q : level.a(bum.class, new faw(x0 * 16 - 8, b.i() - 9, z0 * 16 - 8, x1 * 16 + 24, y1 + 9, z1 * 16 + 24))) if (!(q instanceof coy)) ((bum) q).at();
        for (int x = x0 * 16; x < x1 * 16 + 16; x++) for (int z = z0 * 16; z < z1 * 16 + 16; z++) for (int y = y1 + 1; y >= b.i() - 1; y--) {
          ji at = new ji(x, y, z);
          if (!level.a_(at).l()) level.a(at, parse("air"), 2 | 16);
        }
        for (Object q : level.a(bum.class, new faw(x0 * 16 - 8, b.i() - 9, z0 * 16 - 8, x1 * 16 + 24, y1 + 9, z1 * 16 + 24))) if (!(q instanceof coy)) ((bum) q).at();
        out.println("fill\t" + p[1] + "\t" + index(p[2]) + "\t" + o + "\t" + things + "\t" + mobs);
      }
      case "turn" -> {
        // turn 名字：每种方块的所有状态，转 90°、180°、270° 以后是什么，一种方块一个指纹
        Map<String, Integer> print = new LinkedHashMap<>();
        for (Object o : djn.q) {
          dwy st = (dwy) o;
          String n = str(st).replaceAll("\\[.*", "").replace("minecraft:", "");
          int h = print.getOrDefault(n, 0x811c9dc5);
          for (dqf t : dqf.values()) h = fnv(h, str(st.a(t)) + ";");
          print.put(n, h);
        }
        StringBuilder b = new StringBuilder();
        for (Map.Entry<String, Integer> e : print.entrySet()) b.append(e.getKey() + "," + Integer.toHexString(e.getValue()) + ";");
        out.println("turn\t" + p[1] + "\t" + b);
      }
      case "loot" -> {
        // loot 名字 表 种子：27 格的箱子里各是什么、磨损多少、什么附魔
        evx t = srv.bc().b(aku.a(mc.bg, akv.a("chests/" + p[2])));
        duh chest = new duh(new ji(8, -50, 8), parse("chest"));
        t.a(chest, new evv.a(level).a(eym.f, new fbb(8.5, -49.5, 8.5)).a(eyl.c), Long.parseLong(p[3]));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 27; i++) {
          cwq st = chest.a(i);
          if (st.f()) continue;
          List<String> ench = new ArrayList<>();
          for (ku<?> k : List.<ku<?>>of(kv.e, kv.l, kv.I)) {
            Object v = st.a(k);
            if (v == null) continue;
            if (v instanceof Integer n) { if (n > 0) ench.add("damage=" + n); }
            else { java.util.regex.Matcher m = java.util.regex.Pattern.compile("minecraft:enchantment / minecraft:(\\w+)\\].*?=>(\\d+)").matcher(v.toString()); while (m.find()) ench.add(m.group(1) + "=" + m.group(2)); }
          }
          Collections.sort(ench);
          b.append(i + "," + st.toString().replace("minecraft:", "").replaceAll("(\\d+) (.*)", "$2,$1") + (ench.isEmpty() ? "" : "," + String.join("&", ench)) + ";");
        }
        out.println("loot\t" + p[1] + "\t" + b);
      }
      default -> fort(level, p, out);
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
          else jig(level, p, out);
        } catch (Throwable t) {
          System.err.println("ERR " + line.substring(0, Math.min(200, line.length())));
          t.printStackTrace();
        }
        done.complete(null);
      });
      done.get();
      out.flush();
    }
    out.close();
    System.out.println("MACHINE DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }
}
