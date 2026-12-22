import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;

/**
 * v17：在原版服务端进程里，用固定种子的随机数直接调方块的 randomTick / 骨粉 / canSurvive，记下哪些格子变了
 * （tools/vanilla/make-growth-fixture.py 调用）。
 *
 * 参数：场景文件 输出文件。在一个已经放好 eula.txt、server.properties（超平坦）的目录里运行。
 *
 * jar 是混淆过的，用到的名字（1.21.4）：
 *   ard ServerLevel、dgj Level、ji BlockPos、dwy BlockState、djn Block、azh RandomSource、dgm LevelReader
 *   MinecraftServer.J() overworld、dgj.a_(ji) getBlockState、dgj.a(ji, dwy, int) setBlock、djn.q BLOCK_STATE_REGISTRY、
 *   djn.m() defaultBlockState、dwy.b(ard, ji, azh) randomTick、dwy.a(ard, ji, azh) tick、dwy.a(dgm, ji) canSurvive、azh.a(long) create
 *
 * 场景文件一行一条命令：
 *   set x y z 状态          摆方块（不通知邻居）
 *   wait 毫秒               等光照算完
 *   random|bone|tick 名字 x y z 种子 等待毫秒   调一次，写出一行 "名字 \t 种子 \t x,y,z=状态;……"（变了的格子），然后还原
 *   survive 名字 x y z 状态                      写出 "名字 \t 状态 \t true/false"
 */
public class GrowthDump {
  static final Map<String, List<dwy>> STATES = new HashMap<>();

  static String str(dwy s) {
    String t = s.toString(); // Block{minecraft:wheat}[age=1]
    return t.replace("Block{", "").replace("}", "");
  }

  static dwy parse(String s) {
    int i = s.indexOf('[');
    String name = i < 0 ? s : s.substring(0, i);
    if (!name.contains(":")) name = "minecraft:" + name;
    List<dwy> all = STATES.get(name);
    if (all == null) throw new RuntimeException("没有方块 " + name);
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
    // MinecraftServer.spin：new Thread(() -> ref.get().runServer(), "Server thread")，从线程的 Runnable 里拿 ref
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
        Object v = f.get(run);
        if (v instanceof AtomicReference<?> r) return r.get();
      }
    }
    return null;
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
    // 等控制台那边（python）确认 Done、放好 gamerule 以后写的文件
    while (!Files.exists(Path.of("go"))) Thread.sleep(200);
    net.minecraft.server.MinecraftServer srv = (net.minecraft.server.MinecraftServer) server();
    ard level = srv.J();
    for (Object o : (Iterable<?>) djn.q) {
      dwy s = (dwy) o;
      String t = str(s);
      int i = t.indexOf('[');
      STATES.computeIfAbsent(i < 0 ? t : t.substring(0, i), k -> new ArrayList<>()).add(s);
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
      if (p[0].equals("random") || p[0].equals("bone") || p[0].equals("tick")) Thread.sleep(Long.parseLong(p[6]));
    }
    out.close();
    System.out.println("GROWTH DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }

  static final int R = 13, DOWN = 5, UP = 36;

  static void run(ard level, String[] p, PrintWriter out) throws Exception {
    if (p[0].equals("set")) {
      level.a(new ji(Integer.parseInt(p[1]), Integer.parseInt(p[2]), Integer.parseInt(p[3])), parse(p[4]), 18);
      return;
    }
    int x = Integer.parseInt(p[2]), y = Integer.parseInt(p[3]), z = Integer.parseInt(p[4]);
    ji pos = new ji(x, y, z);
    if (p[0].equals("survive")) {
      out.println(p[1] + "\t" + p[5] + "\t" + parse(p[5]).a((dgm) level, pos));
      return;
    }
    dwy[] before = new dwy[(2 * R + 1) * (2 * R + 1) * (DOWN + UP + 1)];
    int i = 0;
    for (int dy = -DOWN; dy <= UP; dy++) for (int dz = -R; dz <= R; dz++) for (int dx = -R; dx <= R; dx++) before[i++] = level.a_(new ji(x + dx, y + dy, z + dz));
    dwy s = level.a_(pos);
    azh r = azh.a(Long.parseLong(p[5]));
    if (p[0].equals("random")) s.b(level, pos, r);
    else if (p[0].equals("tick")) s.a(level, pos, r);
    else {
      Method m = null;
      for (Class<?> c = s.b().getClass(); c != null && m == null; c = c.getSuperclass())
        for (Method q : c.getDeclaredMethods())
          if (Arrays.equals(q.getParameterTypes(), new Class<?>[] {ard.class, azh.class, ji.class, dwy.class}) && q.getReturnType() == void.class && Modifier.isPublic(q.getModifiers())) m = q;
      m.setAccessible(true);
      m.invoke(s.b(), level, r, pos, s);
    }
    StringBuilder b = new StringBuilder();
    i = 0;
    List<Object[]> undo = new ArrayList<>();
    for (int dy = -DOWN; dy <= UP; dy++)
      for (int dz = -R; dz <= R; dz++)
        for (int dx = -R; dx <= R; dx++) {
          ji q = new ji(x + dx, y + dy, z + dz);
          dwy now = level.a_(q), old = before[i++];
          if (now == old) continue;
          b.append(dx).append(',').append(dy).append(',').append(dz).append('=').append(str(now)).append(';');
          undo.add(new Object[] {q, old});
        }
    // 最后一个数：调完以后随机数的状态（下一个 nextInt），用来检查消耗的随机数个数也一样
    out.println(p[1] + "\t" + p[5] + "\t" + r.f() + "\t" + b);
    for (Object[] u : undo) level.a((ji) u[0], (dwy) u[1], 18);
  }
}
