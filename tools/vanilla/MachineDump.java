import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v22：会往下掉的方块、发射器 / 投掷器、漏斗。在原版服务端进程里直接调（tools/vanilla/make-machine-fixture.py 调用）。
 * 摆方块、拿服务端对象用 WeatherDump 的，假玩家用 FishDump 的。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   clc FallingBlockEntity（a(dgj,ji,dwy) fall、h() tick）、dmk FallingBlock（n(dwy) isFree）、dai DirectionalPlaceContext、dwy.a(dah) canBeReplaced
 *   dlt DispenserBlock、dlz DropperBlock（a(ard,dwy,ji) dispenseFrom）、duu DispenserBlockEntity、dvc HopperBlockEntity（a(dgj,ji,dwy,dvc) pushItemsTick、h cooldownTime）
 *   bse Container（b() getContainerSize、a(int) getItem、a(int,cwq) setItem）、dgj.c_(ji) getBlockEntity、evl.a(long) setGameTime、bum.aq() getType
 */
public class MachineDump extends FishDump {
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
    for (Field f : but.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != but.class) continue;
      f.setAccessible(true);
      if (f.get(null).toString().equals("entity.minecraft.cow")) cow = f.get(null);
    }
    ard level = srv.J();
    for (Object o : (Iterable<?>) djn.q) {
      dwy s = (dwy) o;
      String t = str(s);
      int i = t.indexOf('[');
      STATES.computeIfAbsent(i < 0 ? t : t.substring(0, i), k -> new ArrayList<>()).add(s);
    }
    for (Field f : cwu.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != cwm.class) continue;
      f.setAccessible(true);
      ITEMS.put(f.get(null).toString().replace("minecraft:", ""), (cwm) f.get(null));
    }
    for (String line : lines) {
      String[] p = line.split(" ");
      if (p[0].equals("wait")) {
        Thread.sleep(Long.parseLong(p[1]));
        continue;
      }
      CompletableFuture<Void> done = new CompletableFuture<>();
      srv.execute(() -> {
        try {
          if (p[0].equals("set")) WeatherDump.run(level, p, out);
          else step(level, p, out);
        } catch (Throwable t) {
          System.err.println("ERR " + line);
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

  static final Map<String, cwm> ITEMS = new HashMap<>();

  /** "stone*3" */
  static cwq item(String s) {
    String[] p = s.split("\\*");
    if (p[0].equals("-")) return cwq.j;
    if (!ITEMS.containsKey(p[0])) throw new RuntimeException("没有物品 " + p[0]);
    return new cwq(ITEMS.get(p[0]), p.length > 1 ? Integer.parseInt(p[1]) : 1);
  }

  static String show(cwq s) {
    if (s.f()) return "-";
    return s.toString().replaceAll("^(\\d+) minecraft:(\\w+)$", "$2*$1") + (s.o() > 0 ? "!" + s.o() : "");
  }

  static String slots(bse c) {
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < c.b(); i++) b.append(i > 0 ? "," : "").append(show(c.a(i)));
    return b.toString();
  }

  static Map<ji, dwy> snap(ard level, ji at, int r, int down, int up) {
    Map<ji, dwy> m = new LinkedHashMap<>();
    for (int y = -down; y <= up; y++) for (int x = -r; x <= r; x++) for (int z = -r; z <= r; z++) {
      ji q = new ji(at.u() + x, at.v() + y, at.w() + z);
      m.put(q, level.a_(q));
    }
    return m;
  }

  static String diff(ard level, Map<ji, dwy> before, ji at) {
    StringBuilder b = new StringBuilder();
    for (Map.Entry<ji, dwy> e : before.entrySet()) {
      ji q = e.getKey();
      dwy now = level.a_(q);
      if (now != e.getValue()) b.append(q.u() - at.u()).append(',').append(q.v() - at.v()).append(',').append(q.w() - at.w()).append('=').append(str(now)).append(';');
    }
    return b.toString();
  }

  static void restore(ard level, Map<ji, dwy> before) {
    for (int k = 0; k < 2; k++) for (Map.Entry<ji, dwy> e : before.entrySet()) if (level.a_(e.getKey()) != e.getValue()) level.a(e.getKey(), e.getValue(), 18);
  }

  static List<bum> near(ard level, ji at, double r, double down) {
    List<bum> l = new ArrayList<>();
    for (Object o : level.a(bum.class, new faw(at.u() - r, at.v() - down, at.w() - r, at.u() + 1 + r, at.v() + 1 + r, at.w() + 1 + r), x -> true)) l.add((bum) o);
    return l;
  }

  static String type(bum e) {
    return e.aq().toString().replace("entity.minecraft.", "");
  }

  static void step(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "fall" -> {
        // fall 名字 x y z 种子 牛：这一格的方块开始掉；牛 = 1 时下面站一头牛，看它剩几点血
        ji at = pos(p, 2);
        Map<ji, dwy> before = snap(level, at, 2, 30, 2);
        bum c = null;
        if (p[6].equals("1")) {
          c = make(cow, level);
          c.a_(at.u() + 0.5, -60, at.w() + 0.5);
          level.b(c);
        }
        clc e = clc.a(level, at, level.a_(at));
        if (str(before.get(at)).contains("anvil")) e.b(2f, 40);
        put(bum.class, "ae", e, azh.a(Long.parseLong(p[5])));
        StringBuilder b = new StringBuilder("fall\t" + p[1] + "\t" + p[5] + "\t");
        int n = 0;
        while (!e.dQ() && n < 700) {
          e.h();
          n++;
          if (n <= 40 || n % 50 == 0 || e.dQ()) b.append(n).append('|').append(at(e)).append(';');
        }
        b.append('\t').append(diff(level, before, at)).append('\t');
        for (bum o : near(level, at, 3, 34)) {
          if (o instanceof cld i) b.append(show(i.l())).append(';');
          if (o != c) o.at();
        }
        out.println(b + "\t" + (c == null ? "" : ((bvi) c).eD()));
        if (c != null) c.at();
        e.at();
        restore(level, before);
      }
      case "free" -> {
        // 每个状态：上面的沙子掉不掉（FallingBlock.isFree）、沙子落到这一格能不能替换它
        ji at = pos(p, 1);
        for (List<dwy> l : STATES.values())
          for (dwy s : l) out.println("free\t" + str(s) + "\t" + (dmk.n(s) ? 1 : 0) + "\t" + (s.a(new dai(level, at, jn.a, cwq.j, jn.b)) ? 1 : 0));
      }
      case "touch" -> {
        // touch 名字 x y z dx dy dz 方块：混凝土粉末旁边放上水
        ji at = pos(p, 2), w = new ji(at.u() + Integer.parseInt(p[5]), at.v() + Integer.parseInt(p[6]), at.w() + Integer.parseInt(p[7]));
        dwy a0 = level.a_(at), w0 = level.a_(w);
        level.a(at, parse("red_concrete_powder"), 18);
        level.a(w, parse(p[8]), 3);
        out.println("touch\t" + p[5] + "," + p[6] + "," + p[7] + "\t" + p[8] + "\t" + str(level.a_(at)));
        level.a(w, w0, 18);
        level.a(at, a0, 18);
      }
      case "fill" -> ((bse) level.c_(pos(p, 1))).a(Integer.parseInt(p[4]), item(p[5]));
      case "drop" -> {
        cld e = new cld(level, Double.parseDouble(p[1]), Double.parseDouble(p[2]), Double.parseDouble(p[3]), item(p[4]), 0, 0, 0);
        level.b(e);
      }
      case "disp" -> {
        // disp 名字 x y z 种子 东西,东西：发射器 / 投掷器喷一次
        ji at = pos(p, 2);
        dwy s = level.a_(at);
        duu be = (duu) level.c_(at);
        for (int i = 0; i < 9; i++) be.a(i, cwq.j);
        String[] it = p[6].split(",");
        for (int i = 0; i < it.length; i++) be.a(i, item(it[i]));
        Map<ji, dwy> before = snap(level, at, 2, 2, 2);
        Object old = level.A;
        azh r = azh.a(Long.parseLong(p[5]));
        put(dgj.class, "A", level, r);
        try {
          call(s.b().getClass(), "a", s.b(), new Class<?>[] {ard.class, dwy.class, ji.class}, level, s, at);
        } finally {
          put(dgj.class, "A", level, old);
        }
        StringBuilder b = new StringBuilder("disp\t" + p[1] + "\t" + p[5] + "\t" + p[6] + "\t" + slots(be) + "\t" + diff(level, before, at) + "\t");
        for (bum o : near(level, at, 4, 4)) {
          b.append(type(o)).append('|').append(at(o)).append('|').append(v(o.dy())).append('|').append(o instanceof cld i ? show(i.l()) : "").append(';');
          o.at();
        }
        out.println(b + "\t" + r.f());
        restore(level, before);
      }
      case "ball" -> {
        // ball 名字 x y z 种子 牛：发射器喷一个火焰弹，跟着它 tick 12 下，记每 tick 在哪、烧着了什么
        ji at = pos(p, 2);
        dwy s = level.a_(at);
        duu be = (duu) level.c_(at);
        for (int i = 0; i < 9; i++) be.a(i, i == 0 ? item("fire_charge") : cwq.j);
        Map<ji, dwy> before = snap(level, at, 6, 4, 4);
        bum c = null;
        if (p[6].equals("1")) {
          c = make(cow, level);
          c.a_(at.u() + 3.5, at.v(), at.w() + 0.5);
          level.b(c);
        }
        Object old = level.A;
        put(dgj.class, "A", level, azh.a(Long.parseLong(p[5])));
        try {
          call(s.b().getClass(), "a", s.b(), new Class<?>[] {ard.class, dwy.class, ji.class}, level, s, at);
        } finally {
          put(dgj.class, "A", level, old);
        }
        bum e = null;
        for (bum o : near(level, at, 4, 4)) if (type(o).equals("small_fireball")) e = o;
        StringBuilder b = new StringBuilder("ball\t" + p[1] + "\t" + at(e) + "," + v(e.dy()) + "\t");
        for (int i = 0; i < 12 && !e.dQ(); i++) {
          e.h();
          b.append(at(e)).append(';');
        }
        b.append('\t').append(diff(level, before, at)).append('\t').append(e.dQ() ? 1 : 0).append('\t');
        for (bum o : near(level, at, 8, 4)) {
          if (o != e && o != c) b.append(type(o)).append(';');
          if (o != c) o.at();
        }
        out.println(b + "\t" + (c == null ? "" : ((bvi) c).eD()));
        if (c != null) c.at();
        e.at();
        restore(level, before);
      }
      case "hop" -> {
        // hop 名字 多少tick x,y,z;x,y,z……：按这个顺序每 tick 跑一遍漏斗，里面的东西变了就记
        List<ji> l = new ArrayList<>();
        for (String q : p[3].split(";")) l.add(pos(q.split(","), 0));
        evl data = (evl) get(ard.class, "L", level);
        long t0 = level.ad();
        StringBuilder b = new StringBuilder("hop\t" + p[1] + "\t" + p[2] + "\t");
        String last = "";
        for (int t = 0; t <= Integer.parseInt(p[2]); t++) {
          if (t > 0) {
            data.a(t0 + t);
            for (ji q : l) if (level.c_(q) instanceof dvc h) dvc.a((dgj) level, q, level.a_(q), h);
          }
          StringBuilder now = new StringBuilder();
          for (ji q : l) now.append(slots((bse) level.c_(q))).append('/');
          List<String> ground = new ArrayList<>();
          for (bum o : near(level, l.get(0), 8, 4)) if (o instanceof cld i) ground.add(show(i.l()));
          Collections.sort(ground);
          now.append(String.join(",", ground));
          if (!now.toString().equals(last)) b.append(t).append('|').append(now).append(';');
          last = now.toString();
        }
        data.a(t0);
        out.println(b);
        for (bum o : near(level, l.get(0), 8, 4)) o.at();
      }
      default -> throw new RuntimeException(p[0]);
    }
  }
}
