import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

/**
 * v18：在原版服务端进程里导出经验、经验球、扔出去的鸡蛋 / 雪球 / 附魔之瓶、羊毛混色、幼崽喂养的数
 * （tools/vanilla/make-xp-fixture.py 调用，运行方式和 GrowthDump 一样）。参数：输出文件。
 *
 * 混淆后的名字（1.21.4）：buy ExperienceOrb（b(int) getExperienceValue、h() tick、j followingPlayer）、coy Player
 * （cr 等级、cs 总经验、ct 进度、d(int) giveExperiencePoints、gs() getXpNeededForNextLevel）、are ServerPlayer、
 * dly DropExperienceBlock、brq IntProvider、cvn DyeColor（a(ard, cvn, cvn) 混色）、bud AgeableMob（d_(int) 喂一次长大几秒）、
 * cwq ItemStack、fbb Vec3、bum Entity、but EntityType
 */
public class XpDump {
  static Object server() throws Exception {
    for (Thread t : Thread.getAllStackTraces().keySet()) {
      if (!t.getName().equals("Server thread")) continue;
      Field h = Thread.class.getDeclaredField("holder");
      h.setAccessible(true);
      Object holder = h.get(t);
      Field task = holder.getClass().getDeclaredField("task");
      task.setAccessible(true);
      Object run = task.get(holder);
      for (Field f : run.getClass().getDeclaredFields()) {
        f.setAccessible(true);
        if (f.get(run) instanceof AtomicReference<?> r) return r.get();
      }
    }
    return null;
  }

  static Object get(Class<?> c, String n, Object o) throws Exception {
    Field f = c.getDeclaredField(n);
    f.setAccessible(true);
    return f.get(o);
  }

  static void put(Class<?> c, String n, Object o, Object v) throws Exception {
    Field f = c.getDeclaredField(n);
    f.setAccessible(true);
    f.set(o, v);
  }

  static String pos(bum e) {
    return e.dA() + "," + e.dC() + "," + e.dG();
  }

  static dwy state(String name) {
    for (Object o : (Iterable<?>) djn.q) if (((dwy) o).b().toString().equals("Block{minecraft:" + name + "}")) return ((dwy) o).b().m();
    throw new RuntimeException(name);
  }

  static void set(ard l, int x, int y, int z, String s) {
    l.a(new ji(x, y, z), state(s), 18);
  }

  public static void main(String[] a) throws Exception {
    PrintWriter out = new PrintWriter(a[0], "UTF-8");
    new Thread(() -> {
      try {
        net.minecraft.server.Main.main(new String[] {"--nogui"});
      } catch (Throwable t) {
        t.printStackTrace();
      }
    }).start();
    while (!Files.exists(Path.of("go"))) Thread.sleep(200);
    net.minecraft.server.MinecraftServer srv = (net.minecraft.server.MinecraftServer) server();
    ard level = srv.J();
    CompletableFuture<Void> done = new CompletableFuture<>();
    srv.execute(() -> {
      try {
        run(srv, level, out);
      } catch (Throwable t) {
        System.err.println("ERR");
        t.printStackTrace();
      }
      done.complete(null);
    });
    done.get();
    out.close();
    System.out.println("XP DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }

  static void run(net.minecraft.server.MinecraftServer srv, ard level, PrintWriter out) throws Exception {
    // 一大份经验拆成一个个球：第一个球多大
    StringBuilder b = new StringBuilder("split");
    for (int n = 1; n <= 3000; n++) b.append(' ').append(buy.b(n));
    out.println(b);
    // 挖了给多少经验
    for (Object o : (Iterable<?>) djn.q) {
      dwy s = (dwy) o;
      if (s.b() instanceof dly d && s == s.b().m()) {
        brq p = (brq) get(dly.class, "b", d);
        out.println("block " + s.b().toString().replace("Block{", "").replace("}", "") + " " + p.a() + " " + p.b());
      }
    }
    // 羊毛混色：每对试 40 次（配不出来的是随机挑一个，会出现两种）
    for (cvn x : cvn.values())
      for (cvn y : cvn.values()) {
        TreeSet<String> r = new TreeSet<>();
        for (int i = 0; i < 40; i++) r.add(cvn.a(level, x, y).toString());
        out.println("dye " + x + " " + y + " " + String.join("|", r));
      }
    // 幼崽喂一次长大多少秒
    b = new StringBuilder("feed");
    for (int t = 0; t <= 24000; t += 97) b.append(' ').append(t).append(':').append(bud.d_(t));
    out.println(b);

    // 玩家加经验：等级、进度、总数
    // 混淆后有个类就叫 com，写不了 com.mojang.…，只能反射
    Object profile = Class.forName("com.mojang.authlib.GameProfile").getConstructor(UUID.class, String.class).newInstance(new UUID(1, 2), "probe");
    are p = null;
    for (Constructor<?> c : are.class.getDeclaredConstructors()) p = (are) c.newInstance(srv, level, profile, aqo.a());
    int[] gives = {1, 3, 7, 17, 100, 37, 73, 5, 149, 307, 1, 1, 2, 617, 1237, 2477, 11, -30, -500, 20, -5000, 6, 7, 8, 9, 1000, 5000, 20000};
    for (int g : gives) {
      p.d(g);
      out.println("give " + g + " " + get(coy.class, "cr", p) + " " + get(coy.class, "ct", p) + " " + get(coy.class, "cs", p) + " " + p.gs());
    }

    // 经验球：每 tick 的位置
    int Y = -60;
    for (int x = 0; x < 12; x++) for (int z = 0; z < 4; z++) {
      set(level, 40 + x, Y - 1, z, "ice");
      set(level, 60 + x, Y - 1, z, "slime_block");
      if (x > 0 && x < 11 && z > 0 && z < 3) for (int y = 0; y < 3; y++) set(level, 80 + x, Y + y, z, "water");
      else for (int y = 0; y < 3; y++) set(level, 80 + x, Y + y, z, "glass");
    }
    set(level, 103, Y, 1, "stone");
    double[][] orbs = {
      {20.5, Y + 2, 1.5, 0.15, 0.3, -0.08}, {20.5, Y, 1.5, 0, 0, 0}, {42.5, Y + 1.5, 1.5, 0.2, 0.1, 0.05}, {62.5, Y + 3, 1.5, 0.1, 0, 0},
      {84.5, Y + 0.2, 1.7, 0.05, 0, 0}, {84.5, Y + 4, 1.7, 0.02, 0, 0}, {101.2, Y, 1.5, 0.3, 0.1, 0}, {20.5, Y + 12, 1.5, 0, 0.4, 0}
    };
    for (int k = 0; k < orbs.length; k++) {
      double[] o = orbs[k];
      buy e = new buy(level, o[0], o[1], o[2], 3);
      e.i(new fbb(o[3], o[4], o[5]));
      b = new StringBuilder("orb " + k + " " + o[0] + "," + o[1] + "," + o[2] + "," + o[3] + "," + o[4] + "," + o[5]);
      for (int t = 0; t < 90; t++) {
        tick(e);
        b.append(' ').append(pos(e));
      }
      out.println(b);
    }
    // 被玩家吸过去：玩家站着不动，眼睛高 1.62
    double[][] pull = {{25.5, Y, 1.5, 20.5, Y, 1.5}, {22.0, Y + 3, 5.0, 20.5, Y, 1.5}, {20.5, Y, 9.0, 20.5, Y, 1.5}};
    for (int k = 0; k < pull.length; k++) {
      double[] o = pull[k];
      p.a_(o[3], o[4], o[5]);
      buy e = new buy(level, o[0], o[1], o[2], 3);
      e.i(new fbb(0, 0, 0));
      b = new StringBuilder("pull " + k + " " + o[0] + "," + o[1] + "," + o[2] + "," + o[3] + "," + o[4] + "," + o[5]);
      put(buy.class, "j", e, p);
      for (int t = 0; t < 60; t++) {
        tick(e);
        b.append(' ').append(pos(e));
      }
      out.println(b);
    }

    // 扔出去的东西（还没砸到东西之前）
    for (Field f : but.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != but.class) continue;
      f.setAccessible(true);
      Object type = f.get(null);
      String n = type.toString().replace("entity.minecraft.", "");
      if (!n.equals("egg") && !n.equals("snowball") && !n.equals("experience_bottle")) continue;
      Method make = null;
      for (Method m : but.class.getDeclaredMethods()) if (m.getParameterCount() == 2 && m.getParameterTypes()[0] == dgj.class && m.getParameterTypes()[1] == bus.class && !Modifier.isStatic(m.getModifiers())) make = m;
      for (int k = 0; k < 2; k++) {
        bum e = (bum) make.invoke(type, level, bus.values()[0]);
        double[] o = k == 0 ? new double[] {20.5, 0, 1.5, 0.9, 0.8, -0.3} : new double[] {84.5, Y + 1.5, 1.5, 0.1, 0.05, 0.0};
        e.a_(o[0], o[1], o[2]);
        e.i(new fbb(o[3], o[4], o[5]));
        b = new StringBuilder("throw " + n + " " + o[0] + "," + o[1] + "," + o[2] + "," + o[3] + "," + o[4] + "," + o[5]);
        for (int t = 0; t < (k == 0 ? 40 : 12); t++) {
          tick(e);
          b.append(' ').append(pos(e));
        }
        out.println(b);
      }
    }
  }

  /** 原版 ServerLevel.tickNonPassenger 里 tick 前的两件事：记下旧位置、tickCount + 1 */
  static void tick(bum e) throws Exception {
    put(bum.class, "af", e, (int) get(bum.class, "af", e) + 1);
    e.h();
  }
}
