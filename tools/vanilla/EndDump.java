import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v34：主世界的要塞、末影之眼、末地传送门、蠹虫。在原版服务端进程里直接调（tools/vanilla/make-end-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   eqf StrongholdPieces（$p 一块，h 门的种类；$n 直走廊、$h 牢房、$d 左转、$i 右转、$j 路口房间、$o 楼梯、$l 旋转楼梯、$c 五岔路口、$a 放箱子的走廊、$e 图书馆、$g 传送门房、$b 一小截、$m 起点）
 *   dmd EndPortalFrameBlock、dmc EndPortalBlock、cvt EnderEyeItem、cpk EyeOfEnder、efy EndPodiumFeature、cmg Silverfish（$a 钻进石头、$b 叫醒同伴）
 *   dyv ChunkGeneratorStructureState、eoh ConcentricRingsStructurePlacement、ent StructureSet
 */
public class EndDump extends SmithDump {
  static String flags(enr q) throws Exception {
    StringBuilder b = new StringBuilder();
    for (Field f : q.getClass().getDeclaredFields()) {
      if (Modifier.isStatic(f.getModifiers()) || q.getClass().getName().matches("eqf.[gml]")) continue;
      f.setAccessible(true);
      if (f.getType() == boolean.class || f.getType() == int.class) b.append(':').append(f.get(q));
    }
    return b.toString();
  }

  /** 十二个框架的位置：北边三个从西到东，东边从北到南，南边从东到西，西边从南到北 */
  static int[][] ring() {
    int[][] r = new int[12][];
    for (int i = 0; i < 3; i++) {
      r[i] = new int[] {i - 1, -2};
      r[3 + i] = new int[] {2, i - 1};
      r[6 + i] = new int[] {1 - i, 2};
      r[9 + i] = new int[] {-2, 1 - i};
    }
    return r;
  }
  static void ajo(ard level, ji a, ji b) { for (ji q : ji.c(a, b)) level.a(q, djp.a.m(), 2 | 16); }
  static ji at(ji o, String c) {
    String[] q = c.split(",");
    return o.b(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2]));
  }
  @SuppressWarnings("unchecked")
  static <T> T goal(Class<T> c, cmg m) throws Exception {
    Constructor<?> k = c.getDeclaredConstructors()[0];
    k.setAccessible(true);
    return (T) k.newInstance(m);
  }

  static void end(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "layout" -> {
        // layout 名字 种子 区块x 区块z：由哪些块拼成（用下界的生成器：海平面 32，最低 0）
        env s = start("stronghold", Long.parseLong(p[2]), Integer.parseInt(p[3]), Integer.parseInt(p[4]));
        StringBuilder b = new StringBuilder();
        for (enr q : s.i()) b.append(q.getClass().getName().replace("eqf$", "")).append(",").append(box(q.f())).append(",").append(q.i().toString()).append(",").append(q.g()).append(",").append(get(Class.forName("eqf$p"), "h", q)).append(flags(q)).append(";");
        out.println("layout\t" + p[1] + "\t" + b);
      }
      case "blocks" -> {
        // blocks 名字 种子 区块x 区块z 地形种子：整座放进一片有洞的石头里，每个区块一个指纹；箱子、刷怪笼
        long seed = Long.parseLong(p[2]);
        int terrain = Integer.parseInt(p[5]);
        env s = start("stronghold", seed, Integer.parseInt(p[3]), Integer.parseInt(p[4]));
        enf b = s.a();
        int x0 = b.h() >> 4, x1 = b.k() >> 4, z0 = b.j() >> 4, z1 = b.m() >> 4;
        for (int cx = x0 - 1; cx <= x1 + 1; cx++) for (int cz = z0 - 1; cz <= z1 + 1; cz++) level.a(cx, cz);
        List<enf> boxes = new ArrayList<>();
        for (enr q : s.i()) boxes.add(q.f());
        dwy stone = parse("stone");
        for (enf q : boxes) for (int x = q.h(); x <= q.k(); x++) for (int y = q.i(); y <= q.l(); y++) for (int z = q.j(); z <= q.m(); z++)
          if (hash(x >> 1, terrain + (y >> 1) * 7, z >> 1, 6) > 0) level.a(new ji(x, y, z), stone, 2 | 16);
        // 生成地形时改方块不会惊动旁边的：活的世界里要多带一个标记
        dhh region = (dhh) java.lang.reflect.Proxy.newProxyInstance(dhh.class.getClassLoader(), new Class<?>[] {dhh.class}, (self, m, args) -> {
          boolean set = m.getReturnType() == boolean.class && args != null && args.length >= 3 && args[0] instanceof ji && args[1] instanceof dwy && args[2] instanceof Integer;
          if (set) args[2] = (Integer) args[2] | 16;
          Object v = m.invoke(level, args);
          return set ? Boolean.TRUE : v;
        });
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          eds r = new eds(new edu(0L));
          long deco = r.a(seed, cx * 16, cz * 16);
          r.b(deco, index("stronghold"), step("stronghold"));
          s.a(region, level.b(), gen, r, new enf(cx * 16, -60, cz * 16, cx * 16 + 15, 255, cz * 16 + 15), new dfp(cx, cz));
        }
        StringBuilder things = new StringBuilder(), o = new StringBuilder();
        PrintWriter full = System.getenv("FULL") == null ? null : new PrintWriter(System.getenv("FULL") + p[1] + ".txt");
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          int h = 0x811c9dc5, count = 0;
          for (int y = b.i() - 1; y <= b.l() + 1; y++) for (int z = cz * 16; z < cz * 16 + 16; z++) for (int x = cx * 16; x < cx * 16 + 16; x++) {
            ji at = new ji(x, y, z);
            String t = str(level.a_(at)).replace("minecraft:", "");
            if (level.c_(at) instanceof duh c) things.append(x + "," + y + "," + z + "," + String.valueOf(get(dvi.class, "l", c)).replaceAll(".*minecraft:(chests/[a-z_]+).*", "$1") + "," + get(dvi.class, "m", c) + ";");
            if (level.c_(at) instanceof dvr c) things.append(x + "," + y + "," + z + ",spawner," + c.c().a(new tq()).p("SpawnData").p("entity").l("id") + ";");
            if (t.endsWith("air")) continue;
            h = fnv(h, x + "," + y + "," + z + "," + t + ";");
            count++;
            if (full != null) full.println(x + "," + y + "," + z + "," + t);
          }
          o.append(cx + "," + cz + "," + count + "," + Integer.toHexString(h) + ";");
        }
        if (full != null) full.close();
        for (enf q : boxes) for (int x = q.h(); x <= q.k(); x++) for (int y = q.l(); y >= q.i(); y--) for (int z = q.j(); z <= q.m(); z++) level.a(new ji(x, y, z), djp.a.m(), 2 | 16);
        out.println("blocks\t" + p[1] + "\t" + index("stronghold") + "\t" + o + "\t" + things);
      }
      case "rings" -> {
        // rings 名字：这个世界（种子写在 server.properties 里）的 128 座要塞各从哪个区块开始
        dyv state = (dyv) by(by(level, ara.class), dyv.class);
        StringBuilder b = new StringBuilder();
        for (jr<ent> h : state.a()) if (h.a().b() instanceof eoh e) for (dfp c : state.a(e)) b.append(c.h).append(',').append(c.i).append(';');
        out.println("rings\t" + p[1] + "\t" + level.E() + "\t" + b);
      }
      case "near" -> {
        // near 名字 x y z：末影之眼指的那座要塞
        ji to = level.a(axb.a, new ji(Integer.parseInt(p[2]), Integer.parseInt(p[3]), Integer.parseInt(p[4])), 100, false);
        out.println("near\t" + p[1] + "\t" + (to == null ? "-" : to.u() + "," + to.v() + "," + to.w()));
      }
      case "real" -> {
        // real 名字 cx cz：真的主世界里生成好的一个区块（要塞、周围被它推开的地形）：y = −40 到 39 每一层哪些格子有东西（不算草、水、火把这些），256 位十六进制
        int cx = Integer.parseInt(p[2]), cz = Integer.parseInt(p[3]);
        for (int x = cx - 1; x <= cx + 1; x++) for (int z = cz - 1; z <= cz + 1; z++) level.d(x, z);
        level.d(cx, cz).a(level);
        java.util.regex.Pattern soft = java.util.regex.Pattern.compile("air$|vein|lichen|vine|grass|leaves|flower|moss_carpet|bush|fern|mushroom$|torch$|water|lava|bubble|pointed_dripstone|cobweb|bud$|cluster$");
        StringBuilder b = new StringBuilder();
        for (int y = -40; y < 40; y++) {
          int four = 0;
          for (int i = 0; i < 256; i++) {
            String t = str(level.a_(new ji(cx * 16 + (i & 15), y, cz * 16 + (i >> 4)))).replaceAll("\\[.*", "");
            four = four << 1 | (soft.matcher(t).find() ? 0 : 1);
            if ((i & 3) == 3) {
              b.append(Integer.toHexString(four));
              four = 0;
            }
          }
          b.append(';');
        }
        out.println("real\t" + p[1] + "\t" + level.E() + "\t-\t" + b);
      }
      case "frames" -> {
        // frames 名字 最后一格dx,dz 朝向×12（从西北角顺时针）：十一个框架放好眼睛，最后一个拿末影之眼点上去；哪几格变成了传送门
        ji o = new ji(200, -40, 200);
        ajo(level, o.b(-9, -4, -9), o.b(12, 4, 12));
        String[] last = p[2].split(",");
        String[] face = p[3].split(",");
        ji use = o.b(Integer.parseInt(last[0]), 0, Integer.parseInt(last[1]));
        int[][] ring = ring();
        for (int i = 0; i < 12; i++) {
          ji at = o.b(ring[i][0], 0, ring[i][1]);
          level.a(at, parse("end_portal_frame[eye=" + !at.equals(use) + ",facing=" + face[i] + "]"), 2 | 16);
        }
        are pl = player(level);
        pl.a(bsk.a, new cwq(cwu.tp, 3));
        cwu.tp.a(new daj(pl, bsk.a, new fax(new fbb(use.u() + 0.5, use.v() + 1, use.w() + 0.5), jn.b, use, false)));
        StringBuilder b = new StringBuilder();
        for (int y = -4; y <= 4; y++) for (int z = -9; z <= 12; z++) for (int x = -9; x <= 12; x++) if (level.a_(o.b(x, y, z)).a(djp.fS)) b.append(x + "," + y + "," + z + ";");
        out.println("frames\t" + p[1] + "\t" + pl.b(bsk.a).M() + "\t" + str(level.a_(use)) + "\t" + b);
        ajo(level, o.b(-9, -4, -9), o.b(12, 4, 12));
      }
      case "podium" -> {
        // podium 名字 开没开：返回用的传送门（末影龙的那座），放在一片石头里
        ji o = new ji(200, -30, 200);
        for (ji q : ji.c(o.b(-5, -3, -5), o.b(5, 8, 5))) level.a(q, parse("stone"), 2 | 16);
        new efy(p[2].equals("true")).a(eik.b, level, gen, azh.a(1L), o);
        StringBuilder b = new StringBuilder();
        for (int y = -3; y <= 8; y++) for (int z = -5; z <= 5; z++) for (int x = -5; x <= 5; x++) {
          String t = str(level.a_(o.b(x, y, z))).replace("minecraft:", "");
          if (!t.equals("stone") && !(t.equals("air") && y > 5)) b.append(x + "," + y + "," + z + "," + t + ";");
        }
        out.println("podium\t" + p[1] + "\t" + b);
        ajo(level, o.b(-5, -3, -5), o.b(5, 8, 5));
      }
      case "eye" -> {
        // eye 名字 x y z 目标x 目标y 目标z：末影之眼怎么飞，每 tick 在哪
        cpk e = new cpk(level, d(p[2]), d(p[3]), d(p[4]));
        e.a(new ji(Integer.parseInt(p[5]), Integer.parseInt(p[6]), Integer.parseInt(p[7])));
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 85 && !e.dQ(); i++) {
          tick(level, e);
          b.append(e.dA() + "," + e.dC() + "," + e.dG() + ";");
        }
        out.println("eye\t" + p[1] + "\t" + b);
      }
      case "friends" -> {
        // friends 名字 种子 藏着蠹虫的格子（dx,dy,dz;…）：一只蠹虫挨了打，叫醒了哪几格
        ji o = new ji(200, -30, 200);
        ajo(level, o.b(-12, -7, -12), o.b(12, 7, 12));
        for (String c : p[3].split(";")) level.a(at(o, c), parse("infested_stone"), 2 | 16);
        cmg m = new cmg(but.bd, level);
        m.a_(o.u() + 0.5, o.v(), o.w() + 0.5);
        ccg g = (ccg) goal(Class.forName("cmg$b"), m);
        put(bum.class, "ae", m, azh.a(Long.parseLong(p[2])));
        Method hurt = g.getClass().getMethod("h");
        hurt.setAccessible(true);
        hurt.invoke(g);
        int ticks = 0;
        for (; ticks < 40 && g.b(); ticks++) g.a();
        StringBuilder b = new StringBuilder();
        for (String c : p[3].split(";")) if (level.a_(at(o, c)).l()) b.append(c + ";");
        out.println("friends\t" + p[1] + "\t" + ticks + "\t" + b);
        ajo(level, o.b(-12, -7, -12), o.b(12, 7, 12));
        for (bum e : all(level, "silverfish")) e.at();
      }
      case "hide" -> {
        // hide 名字 种子 y 六面的方块：蠹虫往哪面墙里钻；每 2 tick 试一次，试 30 次
        ji o = new ji(200, -30, 200);
        String[] six = p[4].split(";");
        for (int i = 0; i < 6; i++) level.a(o.a(jn.values()[i]), parse(six[i]), 2 | 16);
        cmg m = new cmg(but.bd, level);
        m.a_(o.u() + 0.5, o.v() + d(p[3]), o.w() + 0.5);
        Object g = goal(Class.forName("cmg$a"), m);
        put(bum.class, "ae", m, azh.a(Long.parseLong(p[2])));
        Method can = g.getClass().getMethod("b"), start = g.getClass().getMethod("d");
        can.setAccessible(true);
        start.setAccessible(true);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < 30 && !m.dQ(); i++) {
          boolean yes = (Boolean) can.invoke(g);
          boolean merge = (Boolean) get(g.getClass(), "j", g);
          b.append(merge ? "m" : yes ? "w" : "-");
          if (merge) { start.invoke(g); break; }
          if (yes) break;
        }
        b.append('\t');
        for (int i = 0; i < 6; i++) b.append(str(level.a_(o.a(jn.values()[i]))).replace("minecraft:", "")).append(';');
        out.println("hide\t" + p[1] + "\t" + b);
        for (int i = 0; i < 6; i++) level.a(o.a(jn.values()[i]), djp.a.m(), 2 | 16);
      }
      case "arrive" -> {
        // arrive 名字 玩家还是猪：走进末地传送门以后到哪；出生平台周围原来乱放着东西
        ard end = srv.a(dgj.k);
        boolean me = p[2].equals("player");
        for (int x = 97; x <= 103; x++) for (int y = 46; y <= 53; y++) for (int z = -3; z <= 3; z++) end.a(new ji(x, y, z), hash(x, y, z, 3) == 0 ? parse("cobblestone") : djp.a.m(), 2 | 16);
        bum who = me ? player(level) : but.aS.a(level, bus.k);
        eua t = ((dmc) djp.fS).a(level, who, new ji(0, 0, 0));
        StringBuilder b = new StringBuilder();
        for (int x = 97; x <= 103; x++) for (int y = 46; y <= 53; y++) for (int z = -3; z <= 3; z++) if (!end.a_(new ji(x, y, z)).l()) b.append(x + "," + y + "," + z + "," + str(end.a_(new ji(x, y, z))).replace("minecraft:", "") + ";");
        out.println("arrive\t" + p[1] + "\t" + t.c() + "\t" + t.d() + "\t" + t.e() + "\t" + b);
      }
      default -> smith(level, p, out);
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
          else end(level, p, out);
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
