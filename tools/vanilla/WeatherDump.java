import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

/**
 * v20：天气。在原版服务端进程里用固定种子的随机数直接调天气循环、降水、火、闪电（tools/vanilla/make-weather-fixture.py 调用）。
 *
 * 参数：命令文件 输出文件。在一个已经放好 eula.txt、server.properties（超平坦）的目录里运行。
 *
 * 用到的混淆名（1.21.4）：
 *   ard ServerLevel、dgj Level、ji BlockPos、dwy BlockState、djn Block、azh RandomSource、dhl Biome、dmo FireBlock、dja BaseFireBlock、bvh LightningBolt
 *   ard.av() advanceWeatherCycle、ard.a(int,int,boolean,boolean) setWeatherParameters、ard.a(ji) tickPrecipitation、ard.b(ji) findLightningTargetAround
 *   dgj.A random、dgj.Y() updateSkyBrightness、dgj.e skyDarken、dgj.c(float) setThunderLevel、dgj.e(float) setRainLevel、dgj.r(ji) isRainingAt
 *   dgj.w/x 雨的程度（上一 tick / 现在）、y/z 雷的程度、evl.f/h/j 晴天 / 雷 / 雨的剩余时间、evl.g/i 在不在打雷 / 下雨
 *   dhl.a(ji, int) getPrecipitationAt、dhl.i climateSettings、dmo.R burnOdds、dmo.Q igniteOdds、bvh.b(int) spawnFire、bvh.e life、bvh.f flashes、bum.ae random
 */
public class WeatherDump {
  static final Map<String, List<dwy>> STATES = new HashMap<>();
  static net.minecraft.server.MinecraftServer srv;
  static Object cow;

  static String str(dwy s) {
    return s.toString().replace("Block{", "").replace("}", "").replace("minecraft:", "");
  }

  static dwy parse(String s) {
    int i = s.indexOf('[');
    List<dwy> all = STATES.get(i < 0 ? s : s.substring(0, i));
    if (all == null) throw new RuntimeException("没有方块 " + s);
    Map<String, String> want = props(str(all.get(0).b().m()));
    if (i >= 0) want.putAll(props(s));
    for (dwy d : all) if (props(str(d)).equals(want)) return d;
    throw new RuntimeException("没有状态 " + s);
  }

  static Map<String, String> props(String s) {
    Map<String, String> m = new TreeMap<>();
    int i = s.indexOf('[');
    if (i < 0) return m;
    for (String kv : s.substring(i + 1, s.length() - 1).split(",")) m.put(kv.split("=")[0], kv.split("=")[1]);
    return m;
  }

  static Object server() throws Exception {
    for (Thread t : Thread.getAllStackTraces().keySet()) {
      if (!t.getName().equals("Server thread")) continue;
      Object holder = get(Thread.class, "holder", t);
      Object run = get(holder.getClass(), "task", holder);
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

  static Object call(Class<?> c, String n, Object o, Class<?>[] t, Object... a) throws Exception {
    Method m = c.getDeclaredMethod(n, t);
    m.setAccessible(true);
    return m.invoke(o, a);
  }

  static bum make(Object type, ard level) throws Exception {
    for (Method m : but.class.getDeclaredMethods())
      if (m.getParameterCount() == 2 && m.getParameterTypes()[0] == dgj.class && m.getParameterTypes()[1] == bus.class && !Modifier.isStatic(m.getModifiers())) return (bum) m.invoke(type, level, bus.values()[0]);
    return null;
  }

  static ji pos(String[] p, int i) {
    return new ji(Integer.parseInt(p[i]), Integer.parseInt(p[i + 1]), Integer.parseInt(p[i + 2]));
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
    for (Object o : (Iterable<?>) djn.q) {
      dwy s = (dwy) o;
      String t = str(s);
      int i = t.indexOf('[');
      STATES.computeIfAbsent(i < 0 ? t : t.substring(0, i), k -> new ArrayList<>()).add(s);
    }
    for (Field f : but.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != but.class) continue;
      f.setAccessible(true);
      if (f.get(null).toString().equals("entity.minecraft.cow")) cow = f.get(null);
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
          run(level, p, out);
        } catch (Throwable t) {
          System.err.println("ERR " + line);
          t.printStackTrace();
        }
        done.complete(null);
      });
      done.get();
      if (p[0].equals("run")) Thread.sleep(12);
    }
    out.close();
    System.out.println("WEATHER DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }

  static final int R = 12, DOWN = 5, UP = 10;

  static void run(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "set" -> level.a(pos(p, 1), parse(p[4]), 18);
      case "odds" -> {
        // 每种方块：点着的难易、烧掉的难易（FireBlock 里登记过的）
        Map<?, ?> burn = (Map<?, ?>) get(dmo.class, "R", djp.cy), ignite = (Map<?, ?>) get(dmo.class, "Q", djp.cy);
        for (List<dwy> l : STATES.values()) {
          djn b = l.get(0).b();
          if (ignite.containsKey(b) || burn.containsKey(b)) out.println("odds\t" + str(b.m()).split("\\[")[0] + "\t" + ignite.get(b) + "\t" + burn.get(b));
        }
      }
      case "motion" -> {
        // 不挡雨的方块（Heightmap.Types.MOTION_BLOCKING 的条件；含水的状态挡，这里不看）
        java.util.function.Predicate<dwy> p1 = (java.util.function.Predicate<dwy>) ect.a.e.e();
        for (List<dwy> l : STATES.values()) {
          Set<Boolean> r = new HashSet<>();
          for (dwy s : l) if (s.y().c()) r.add(p1.test(s));
          if (!r.isEmpty() && !r.contains(true)) out.println("motion\t" + str(l.get(0)).split("\\[")[0]);
        }
      }
      case "biomes" -> {
        // 每种群系：温度、下不下雨、修饰；几个位置的降水
        ke<?> reg = null;
        for (Object d : level.K_().a().toList()) {
          ke<?> r = (ke<?>) ((kf.d<?>) d).b();
          if (r.g().toString().contains("worldgen/biome]")) reg = r;
        }
        azh r = azh.a(20L);
        for (Object k : new TreeSet<>(reg.i().stream().map(Object::toString).toList())) {
          dhl b = (dhl) reg.a(akv.a((String) k));
          Object c = get(dhl.class, "i", b);
          out.print("biome\t" + k.toString().replace("minecraft:", "") + "\t" + get(c.getClass(), "c", c) + "\t" + get(c.getClass(), "b", c) + "\t" + get(c.getClass(), "d", c).toString().toLowerCase() + "\t");
          for (int i = 0; i < 40; i++) {
            int x = r.a(20000) - 10000, y = i < 8 ? 63 + r.a(20) : 60 + r.a(200), z = r.a(20000) - 10000;
            out.print(x + "," + y + "," + z + "," + b.a(new ji(x, y, z), 63).toString().charAt(0) + ";");
          }
          out.println();
        }
      }
      case "darken" -> {
        for (int t = 0; t < 24000; t += 250)
          for (float[] w : new float[][] {{0, 0}, {1, 0}, {1, 1}, {0.37f, 0}, {0.81f, 0.42f}, {0.5f, 1}}) {
            level.b((long) t);
            level.e(w[0]);
            level.c(w[1]);
            level.Y();
            out.println("darken\t" + t + "\t" + w[0] + "\t" + w[1] + "\t" + get(dgj.class, "e", level) + "\t" + level.ag() + "\t" + level.af());
          }
        level.b(6000L);
        level.e(0f);
        level.c(0f);
      }
      case "cycle" -> {
        // cycle 种子 晴天时间 雷时间 雨时间 雷 雨 多少tick：状态一变就记下来，外加每 777 tick 一次
        evl data = (evl) get(ard.class, "L", level);
        Object old = level.A;
        put(dgj.class, "A", level, azh.a(Long.parseLong(p[1])));
        level.e(0f);
        level.c(0f);
        data.a(Integer.parseInt(p[2]));
        data.b(Integer.parseInt(p[3]));
        data.c(Integer.parseInt(p[4]));
        data.a(p[5].equals("1"));
        data.b(p[6].equals("1"));
        StringBuilder b = new StringBuilder("cycle\t" + String.join(",", Arrays.copyOfRange(p, 1, 8)) + "\t");
        ((dgf.a) level.O().a(dgf.w)).a(true, srv);
        String last = "";
        int n = Integer.parseInt(p[7]);
        for (int t = 1; t <= n; t++) {
          call(ard.class, "av", level, new Class<?>[0]);
          boolean th = data.g(), ra = data.i();
          String now = th + "," + ra + "," + level.ag() + "," + level.af();
          if (!now.equals(last) || t % 7777 == 0 || t < 4)
            b.append(t).append(',').append(data.f()).append(',').append(data.h()).append(',').append(data.j()).append(',')
              .append(now.replace("true", "1").replace("false", "0")).append(',').append(get(dgj.class, "x", level)).append(',').append(get(dgj.class, "z", level)).append(';');
          last = now;
        }
        out.println(b);
        put(dgj.class, "A", level, old);
        ((dgf.a) level.O().a(dgf.w)).a(false, srv);
        level.a(0, 0, false, false);
      }
      case "rain" -> {
        // rain 雨 雷：设成某个程度
        level.e(Float.parseFloat(p[1]));
        level.c(Float.parseFloat(p[2]));
        ((evl) get(ard.class, "L", level)).b(Float.parseFloat(p[1]) > 0);
      }
      case "layers" -> ((dgf.d) level.O().a(dgf.U)).a(Integer.parseInt(p[1]), srv);
      case "israin" -> out.println("israin\t" + p[1] + "\t" + level.r(pos(p, 2)));
      case "firestate" -> out.println("firestate\t" + p[1] + "\t" + str(dja.a(level, pos(p, 2))));
      case "target" -> {
        Object old = level.A;
        put(dgj.class, "A", level, azh.a(1L));
        ji at = pos(p, 2), r = (ji) call(ard.class, "b", level, new Class<?>[] {ji.class}, at);
        out.println("target\t" + p[1] + "\t" + (r.u() - at.u()) + "," + (r.v() - at.v()) + "," + (r.w() - at.w()));
        put(dgj.class, "A", level, old);
      }
      case "run" -> change(level, p, out);
      default -> throw new RuntimeException(p[0]);
    }
  }

  /** run 操作 名字 x y z 种子：调一次，记下哪些格子变了，然后还原 */
  static void change(ard level, String[] p, PrintWriter out) throws Exception {
    ji at = pos(p, 3);
    int x = at.u(), y = at.v(), z = at.w();
    dwy[] before = new dwy[(2 * R + 1) * (2 * R + 1) * (DOWN + UP + 1)];
    int i = 0;
    for (int dy = -DOWN; dy <= UP; dy++) for (int dz = -R; dz <= R; dz++) for (int dx = -R; dx <= R; dx++) before[i++] = level.a_(new ji(x + dx, y + dy, z + dz));
    dwy s = level.a_(at);
    // 平时关掉火的计划刻（摆好的火会自己烧），只在我们调的这一下打开
    ((dgf.a) level.O().a(dgf.b)).a(true, srv);
    azh r = azh.a(Long.parseLong(p[6]));
    Object old = level.A;
    String extra = "";
    if (p[1].equals("tick") || p[1].equals("random")) {
      put(dgj.class, "A", level, azh.a(99L)); // 火给自己安排下一次用的是世界的随机数，不算在内
      if (p[1].equals("tick")) s.a(level, at, r);
      else s.b(level, at, r);
    } else if (p[1].equals("precip")) {
      put(dgj.class, "A", level, r);
      level.a(at);
    } else {
      bvh b = (bvh) make(but.aw, level);
      b.a_(x + 0.5, y, z + 0.5);
      put(bum.class, "ae", b, r);
      azh lr = azh.a(Long.parseLong(p[6]) + 1000);
      put(dgj.class, "A", level, lr);
      if (p[1].equals("bolt")) {
        // 旁边站一头牛，看它挨了几下、着火多久；闪电每 tick 的 life / flashes
        put(bvh.class, "f", b, r.a(3) + 1);
        bvi c = (bvi) make(cow, level);
        c.a_(x + 2.5, y, z + 0.5);
        level.b((bum) c);
        StringBuilder sb = new StringBuilder();
        for (int t = 0; t < 60 && !b.dQ(); t++) {
          b.h();
          sb.append(get(bvh.class, "e", b)).append('/').append(get(bvh.class, "f", b)).append(' ');
        }
        extra = "\t" + sb.toString().trim() + "\t" + c.eD() + "\t" + get(bum.class, "aH", c);
        c.at();
      } else call(bvh.class, "b", b, new Class<?>[] {int.class}, 4);
      if (p[1].equals("bolt")) extra += "\t" + lr.f();
    }
    put(dgj.class, "A", level, old);
    ((dgf.a) level.O().a(dgf.b)).a(false, srv);
    StringBuilder b = new StringBuilder();
    i = 0;
    List<Object[]> undo = new ArrayList<>();
    for (int dy = -DOWN; dy <= UP; dy++)
      for (int dz = -R; dz <= R; dz++)
        for (int dx = -R; dx <= R; dx++) {
          ji q = new ji(x + dx, y + dy, z + dz);
          dwy now = level.a_(q), was = before[i++];
          if (now == was) continue;
          b.append(dx).append(',').append(dy).append(',').append(dz).append('=').append(str(now)).append(';');
          undo.add(new Object[] {q, was});
        }
    out.println("run\t" + p[2] + "\t" + p[6] + "\t" + r.f() + "\t" + b + extra);
    // 还原两遍：火先放回去、它贴着的木板还没放回去的话，火当场就没了
    for (int k = 0; k < 2; k++) for (Object[] u : undo) level.a((ji) u[0], (dwy) u[1], 18);
  }
}
