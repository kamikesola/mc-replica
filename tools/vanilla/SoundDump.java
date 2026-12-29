import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v37：声音。每种方块、门、生物用哪些声音、多大声；走路、落地、下水的时候第几 tick 响、响什么（tools/vanilla/make-sound-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   avz SoundEvent（a() 名字）、drf SoundType（a 音量 b 音高 c 破坏 d 踩 e 放 f 敲 g 摔）、dwx$a.A() 这一格是哪种 SoundType
 *   dxn BlockSetType、dyk WoodType（门、按钮、压力板、栅栏门的声音）
 *   bum.a(avz, float, float) playSound、bum.az() baseTick、bum.a(bvm, fbb) move、bvk.u() 平时的叫声、bvk.T() 隔多久叫、bvi.fg() 多大声
 */
public class SoundDump extends CityDump {
  static final List<String> heard = new ArrayList<>();
  static String id(avz e) { return e == null ? "-" : e.a().toString().replace("minecraft:", ""); }
  static void hear(avz e, float v, float p) { heard.add(id(e) + "," + v + "," + p); }

  /** 僵尸、玩家，只把发出的声音记下来 */
  static class Walker extends cms {
    Walker(dgj l) { super((but<? extends cms>) TYPES.get("zombie"), l); }
    public void a(avz e, float v, float p) { hear(e, v, p); }
    public int T() { return 1 << 30; }
  }
  // 有个混淆后的类就叫 com，写不了 com.mojang……，只能反射
  @SuppressWarnings("unchecked")
  static <T> T profile() {
    try {
      return (T) Class.forName("com.mojang.authlib.GameProfile").getConstructor(UUID.class, String.class).newInstance(new UUID(1, 2), "p");
    } catch (Exception e) { throw new RuntimeException(e); }
  }
  static class Person extends coy {
    Person(dgj l) { super(l, new ji(0, 0, 0), 0, profile()); }
    public void a(avz e, float v, float p) { hear(e, v, p); }
    public boolean Z_() { return false; }
    public boolean b() { return false; }
  }

  static Object field(Object o, Class<?> type) throws Exception {
    for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass()) for (Field f : c.getDeclaredFields())
      if (f.getType() == type && !Modifier.isStatic(f.getModifiers())) { f.setAccessible(true); return f.get(o); }
    return null;
  }
  static Object up(Object o, String name, Class<?>[] t, Object... a) throws Exception {
    for (Class<?> c = o.getClass(); c != null; c = c.getSuperclass()) {
      try {
        Method m = c.getDeclaredMethod(name, t);
        m.setAccessible(true);
        return m.invoke(o, a);
      } catch (NoSuchMethodException e) {}
    }
    throw new NoSuchMethodException(name);
  }

  static void sound(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "tables" -> {
        for (Object o : mb.e) {
          djn b = (djn) o;
          String name = mb.e.b(b).toString().replace("minecraft:", "");
          Set<String> kinds = new LinkedHashSet<>();
          for (Object s : b.l().a()) {
            drf t = ((dwy) s).A();
            kinds.add(t.a() + "," + t.b() + "," + id(t.c()) + "," + id(t.d()) + "," + id(t.e()) + "," + id(t.f()) + "," + id(t.g()));
          }
          out.println("block\t" + name + "\t" + String.join(";", kinds));
          dyk w = (dyk) field(b, dyk.class);
          dxn d = (dxn) field(b, dxn.class);
          if (d == null && w != null) d = w.c();
          if (d != null) out.println("set\t" + name + "\t" + d.b() + "\t" + String.join(",", id(d.h()), id(d.i()), id(d.j()), id(d.k()), id(d.l()), id(d.m()), id(d.n()), id(d.o())) + "\t" + (w == null ? "-" : id(w.f()) + "," + id(w.g())));
        }
      }
      case "mob" -> {
        // mob 种类：平时叫什么、隔多久、多大声、挨打、死、游泳、下水、摔
        bvi m = (bvi) make(TYPES.get(p[1]), level);
        btc hurt = m.dW().p();
        bvi.a fall = (bvi.a) up(m, "eM", new Class<?>[0]);
        out.println("mob\t" + p[1] + "\t" + String.join("\t", m instanceof bvk ? id((avz) up(m, "u", new Class<?>[0])) : "-", m instanceof bvk ? "" + up(m, "T", new Class<?>[0]) : "0", "" + up(m, "fg", new Class<?>[0]),
          id((avz) up(m, "e", new Class<?>[] {btc.class}, hurt)), id((avz) up(m, "o_", new Class<?>[0])), id((avz) up(m, "aV", new Class<?>[0])), id((avz) up(m, "aW", new Class<?>[0])), id(fall.a()), id(fall.b()), "" + m.dm().a()));
      }
      case "walk" -> {
        // walk 名字 谁 方块（x,y,z,状态;…） 起点 潜行 每 tick 走多少（x,y,z;…）
        blocks(level, p[3], true);
        String[] at = p[4].split(",");
        bvi e = p[2].equals("player") ? new Person(level) : new Walker(level);
        put(bum.class, "ae", e, azh.a(5L));
        e.a_(d(at[0]), d(at[1]), d(at[2]));
        if (p[5].equals("1")) { e.b(bvu.f); e.g(true); }
        StringBuilder b = new StringBuilder();
        for (String s : p[6].split(";")) {
          String[] q = s.split(",");
          heard.clear();
          fbb v = new fbb(d(q[0]), d(q[1]), d(q[2]));
          e.i(v);
          double x = e.dA(), y = e.dC(), z = e.dG();
          e.az();
          e.i(v);
          e.a(bvm.a, v);
          b.append((e.dA() - x) + "," + (e.dC() - y) + "," + (e.dG() - z) + "," + (e.aJ() ? 1 : 0) + "," + (e.bj() ? 1 : 0) + "|" + String.join("|", heard)).append(';');
          heard.clear();
          e.x(20f);
          put(bum.class, "aj", e, 0);
        }
        out.println("walk\t" + p[1] + "\t" + b);
        blocks(level, p[3], false);
      }
      default -> throw new RuntimeException(p[0]);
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
          else sound(level, p, out);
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
