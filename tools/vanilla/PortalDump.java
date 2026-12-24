import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v28：下界传送门。在原版服务端进程里直接调（tools/vanilla/make-portal-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   etz PortalShape、ety PortalForcer（ard.S）、dou NetherPortalBlock、l BlockUtil（l$a 矩形：a 最小角、b 宽、c 高）、bvt PortalProcessor
 *   djp.eq 传送门、djp.cv 黑曜石；jn$a.a/b/c 轴 X/Y/Z；eua TeleportTransition（c() 位置、e() 转多少度）；dgj.i/j 主世界、下界的 key
 */
public class PortalDump extends MonsterDump {
  /** 坐标 → 看起来随机、两边一样的整数 0..n-1（tests/portals28.test.ts 里有同一个） */
  static int hash(int x, int y, int z, int n) {
    int h = x * 0x27d4eb2d ^ y * 0x165667b1 ^ z * 0x9e3779b1;
    h = (h ^ (h >>> 15)) * 0x85ebca6b;
    h ^= h >>> 13;
    return Integer.remainderUnsigned(h, n);
  }

  /** 考场地形：hills 丘陵、spikes 尖刺、caves 洞、nethersolid 实心、netherroof 顶上只剩两三格高 */
  static String terrain(String kind, int seed, int x, int y, int z, int bottom, int top) {
    int d = y - bottom;
    if (d < 0 || y > top) return null;
    if (kind.startsWith("nether") && (y == bottom || y == top && !kind.equals("netherroof"))) return "bedrock";
    switch (kind) {
      case "hills": {
        int h = hash(x >> 2, seed, z >> 2, 7) + hash(x, seed + 1, z, 2);
        if (d < h) return "stone";
        // 水和岩浆不能在一起：挨着的话一摆上就碰成黑曜石了
        String wet = seed % 2 == 0 ? "water" : "lava";
        if (d == h) return new String[] {"air", "air", "short_grass", "snow", wet, wet, "torch", "air"}[hash(x >> 1, seed + 2, z >> 1, 8)];
        return "air";
      }
      case "spikes":
        return d <= hash(x, seed, z, 14) ? "stone" : "air";
      case "caves", "nethercaves":
        return hash(x >> 2, (y >> 2) + seed * 1000, z >> 2, 5) < 3 ? (d < 12 ? "lava" : "air") : "netherrack";
      case "nethertight":
        return hash(x >> 1, (y >> 1) + seed * 1000, z >> 1, 3) == 0 ? "air" : "netherrack";
      case "netherroof":
        return y == top ? "air" : d < 121 + seed % 4 ? "netherrack" : "air";
      case "nethersolid":
        return "netherrack";
    }
    return "air";
  }

  static jn.a axis(String s) { return (jn.a) jn.a.class.getEnumConstants()[s.equals("x") ? 0 : s.equals("y") ? 1 : 2]; }
  static ji at(String s) {
    String[] q = s.split(",");
    return new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2]));
  }
  static String xyz(km p) { return p.u() + "," + p.v() + "," + p.w(); }
  static String rect(l.a r) { return xyz(r.a) + "," + r.b + "," + r.c; }

  /** 这一片里的传送门方块 */
  static String portals(ard level, ji c, int r) {
    StringBuilder b = new StringBuilder();
    for (int y = c.v() - r; y <= c.v() + r; y++) for (int x = c.u() - r; x <= c.u() + r; x++) for (int z = c.w() - r; z <= c.w() + r; z++) {
      String s = str(level.a_(new ji(x, y, z)));
      if (s.contains("nether_portal")) b.append(x + "," + y + "," + z + "," + (s.contains("axis=x") ? "x" : "z") + ";");
    }
    return b.toString();
  }
  static void wipe(ard level, ji c, int r) {
    dwy air = parse("air");
    for (int y = Math.max(-60, c.v() - r); y <= c.v() + r; y++) for (int x = c.u() - r; x <= c.u() + r; x++) for (int z = c.w() - r; z <= c.w() + r; z++) {
      ji p = new ji(x, y, z);
      if (level.a_(p) != air) level.a(p, air, 2 | 16);
    }
  }

  static void portal(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "light" -> {
        // light 名字 点火的位置 门框方块 拆哪些(或 -)：点着以后有哪些传送门；一个一个拆，每次剩下哪些
        ji c = at(p[2]);
        build(level, p[3]);
        level.a(c, parse("fire"), 11);
        StringBuilder b = new StringBuilder(portals(level, c, 24)).append("\t").append(str(level.a_(c)).replaceAll("\\[.*", ""));
        if (!p[4].equals("-")) for (String q : p[4].split(";")) {
          String[] w = q.split(",");
          level.a(at(q), parse(w[3].replace('&', ',')), 3);
          b.append("\t").append(portals(level, c, 24));
        }
        wipe(level, c, 26);
        out.println("light\t" + p[1] + "\t" + b);
      }
      case "can" -> {
        // can 名字 位置 朝向 方块：打火石能不能点（BaseFireBlock.canBePlacedAt）
        build(level, p[4]);
        jn dir = jn.class.getEnumConstants()["abcdef".indexOf(p[3])];
        boolean ok = dja.a(level, at(p[2]), dir);
        wipe(level, at(p[2]), 8);
        out.println("can\t" + p[1] + "\t" + ok);
      }
      case "place" -> {
        // place 名字 地形 种子 x,y,z 轴：门造在哪、改了哪些方块
        boolean nether = p[2].startsWith("nether");
        ard w = nether ? srv.a(dgj.j) : level;
        ji c = at(p[4]);
        int bottom = nether ? 0 : -60, top = nether ? 127 : -20, seed = Integer.parseInt(p[3]);
        for (int x = c.u() - 20; x <= c.u() + 20; x++) for (int z = c.w() - 20; z <= c.w() + 20; z++) for (int y = bottom; y <= top; y++) w.a(new ji(x, y, z), parse(terrain(p[2], seed, x, y, z, bottom, top)), 2 | 16);
        ety f = (ety) get(ard.class, "S", w);
        Optional<l.a> o = f.a(c, axis(p[5]));
        StringBuilder b = new StringBuilder();
        if (o.isPresent()) {
          ji m = o.get().a;
          for (int x = m.u() - 4; x <= m.u() + 5; x++) for (int z = m.w() - 4; z <= m.w() + 5; z++) for (int y = m.v() - 3; y <= m.v() + 5; y++) {
            String s = str(w.a_(new ji(x, y, z))), t = terrain(p[2], seed, x, y, z, bottom, top);
            if (t == null) t = "air";
            if (y < bottom) continue;
            if (s.contains("obsidian") || s.contains("nether_portal") || (s.endsWith("air") && !t.equals("air") && !t.equals("lava") && !t.equals("water"))) b.append((x - m.u()) + "," + (y - m.v()) + "," + (z - m.w()) + "," + s.replace("minecraft:", "").substring(0, 1) + ";");
          }
        }
        out.println("place\t" + p[1] + "\t" + (o.isPresent() ? rect(o.get()) : "-") + "\t" + b);
        for (int x = c.u() - 20; x <= c.u() + 20; x++) for (int z = c.w() - 20; z <= c.w() + 20; z++) {
          for (int y = bottom; y <= top + 8; y++) w.a(new ji(x, y, z), parse("air"), 2 | 16);
          // 悬空造的那种门高度跟着来的地方走，造在哪就清哪
          if (o.isPresent()) for (int y = o.get().a.v() - 2; y < o.get().a.v() + 6; y++) if (y > bottom) w.a(new ji(x, y, z), parse("air"), 2 | 16);
        }
      }
      case "poi" -> build(level, p[1]);
      case "near" -> {
        // near 名字 x,y,z 去下界吗 传送门方块：最近的是哪一格。方块要先用 poi 摆上：
        // 兴趣点（POI）是排队登记的，同一个任务里查不到
        ety f = (ety) get(ard.class, "S", level);
        Optional<ji> o = f.a(at(p[2]), p[3].equals("1"), level.F_());
        out.println("near\t" + p[1] + "\t" + (o.isPresent() ? xyz(o.get()) : "-"));
        unbuild(level, p[4]);
      }
      case "rect" -> {
        // rect 名字 x,y,z 轴 方块：包含这一格的最大一扇
        build(level, p[4]);
        ji c = at(p[2]);
        dwy s = level.a_(c);
        l.a r = l.a(c, axis(p[3]), 21, axis("y"), 21, q -> level.a_(q) == s);
        out.println("rect\t" + p[1] + "\t" + rect(r));
        unbuild(level, p[4]);
      }
      case "exit" -> {
        // exit 名字 生物 进去的门(x,y,z,宽,高,轴) 在哪 出来的门 挡着的方块：从那边哪里出来、转多少度
        String[] a = p[3].split(","), b = p[5].split(",");
        bum e = make(TYPES.get(p[2]), level);
        String[] q = p[4].split(",");
        e.a_(d(q[0]), d(q[1]), d(q[2]));
        for (int i = 0; i < Integer.parseInt(b[3]); i++) for (int j = 0; j < Integer.parseInt(b[4]); j++)
          level.a(new ji(Integer.parseInt(b[0]) + (b[5].equals("x") ? i : 0), Integer.parseInt(b[1]) + j, Integer.parseInt(b[2]) + (b[5].equals("x") ? 0 : i)), parse("nether_portal[axis=" + b[5] + "]"), 2 | 16);
        build(level, p[6]);
        l.a ra = new l.a(at(p[3]), Integer.parseInt(a[3]), Integer.parseInt(a[4])), rb = new l.a(at(p[5]), Integer.parseInt(b[3]), Integer.parseInt(b[4]));
        fbb rel = e.a(axis(a[5]), ra);
        Method m = dou.class.getDeclaredMethod("a", ard.class, l.a.class, jn.a.class, fbb.class, bum.class, eua.a.class);
        m.setAccessible(true);
        eua t = (eua) m.invoke(null, level, rb, axis(a[5]), rel, e, null);
        out.println("exit\t" + p[1] + "\t" + rel.d + "," + rel.e + "," + rel.f + "\t" + t.c().d + "," + t.c().e + "," + t.c().f + "," + t.e());
        wipe(level, at(p[5]), 6);
      }
      case "wait" -> {
        // wait 创造吗 进出：1 在门里 0 不在，每 tick 数到几、走不走
        are pl = stand(level, "8.5,-60,8.5", false);
        cou ab = pl.gj();
        ab.a = p[1].equals("1");
        bvt t = new bvt((dpk) djp.eq, new ji(8, -60, 8));
        t.a(false);
        StringBuilder b = new StringBuilder();
        for (char c : p[2].toCharArray()) {
          if (c == '1') t.a(true);
          boolean go = t.a(level, pl, true);
          b.append(t.d()).append(go ? "!" : "").append(t.b() ? "x" : "").append(' ');
          if (t.b()) t = new bvt((dpk) djp.eq, new ji(8, -60, 8));
          if (t.d() == 0 && c == '0') t.a(false);
        }
        ab.a = false;
        out.println("wait\t" + p[1] + "\t" + p[2] + "\t" + b);
      }
      case "delay" -> out.println("delay\t" + p[1] + "\t" + (p[1].equals("player") ? stand(level, "8.5,-60,8.5", false).bX() : make(TYPES.get(p[1]), level).bX()));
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
          else portal(level, p, out);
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
