import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v50：骆驼（tools/vanilla/make-camel-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   ciq Camel：gF() 坐下、gG() 站起来、gH() 一下站好、gv() 坐着、gE() 正在换姿势、gI() 换了多久、x() 正在冲、c() 还要歇多久、b(int) 松开跳跃键
 *   evk.a(long) 改世界的 gameTime（坐下多久了按它算，这里一刻一刻往前拨）；bum.h(boolean) 疾跑
 */
public class CamelDump extends MountDump {
  static class Hump extends ciq {
    Hump(dgj l) { super((but<? extends ciq>) TYPES.get("camel"), l); }
    protected void a(ard l) {} // 大脑不转，自己哪也不想去
    public boolean dh() { return true; }
    public void a(avz e, float v, float p) { hear(e, v, p); }
  }
  static Rider mate;
  static ciq camel(ard level, String nbt) throws Exception {
    ciq e = new Hump(level);
    if (!nbt.equals("-")) e.g((tq) uo.a(nbt));
    return e;
  }
  static void time(ard level, long t) throws Exception { ((evk) get(dgj.class, "B", level)).a(t); }

  static void camels(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    if (me == null) me = new Rider(level);
    if (mate == null) mate = new Rider(level);
    down();
    if (mate.dk() != null) mate.dk().bP();
    me.sneak = false;
    // 世界刚开的时候才走了几刻，站起来多久就算不对
    if (level.ad() < 100000) time(level, 100000);
    switch (p[0]) {
      case "hump" -> {
        // hump 名字 方块 x,y,z,yaw nbt 几个人 每 tick：左右,前后,朝向,抬头低头,松开跳跃键攒了多少（-1 没松）,疾跑,坐下站起来（1、2、3 一下站好）
        long t = 100000;
        time(level, t);
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        ciq h = camel(level, p[4]);
        h.gH();
        h.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        h.n(h.dL());
        h.o(h.dL());
        int n = Integer.parseInt(p[5]);
        if (n > 0) me.a(h, true);
        if (n > 1) mate.a(h, true);
        StringBuilder s = new StringBuilder();
        for (String k : p[6].split(";")) {
          String[] q = k.split(",");
          int act = Integer.parseInt(q[6]);
          if (act == 1) h.gF();
          if (act == 2) h.gG();
          if (act == 3) h.gH();
          me.bn = Float.parseFloat(q[0]);
          me.bp = Float.parseFloat(q[1]);
          me.v(Float.parseFloat(q[2]));
          me.w(Float.parseFloat(q[3]));
          int jump = Integer.parseInt(q[4]);
          if (jump >= 0 && h.a() && h.c() == 0) {
            h.b(jump);
            h.c(jump);
          }
          me.h(q[5].equals("1"));
          time(level, ++t);
          h.bz();
          h.h();
          if (n > 0) h.j((bum) me);
          if (n > 1) h.j((bum) mate);
          s.append(v3(h.dt()) + "," + v3(h.dy()) + "," + (h.aJ() ? 1 : 0) + "," + (h.gv() ? 1 : 0) + "," + (h.gE() ? 1 : 0) + "," + h.gI() + "," + (h.x() ? 1 : 0) + "," + h.c() + "," + h.dL() + "," + h.dr() + "," + v3(me.dt()) + "," + v3(mate.dt())).append(';');
        }
        down();
        if (mate.dk() != null) mate.dk().bP();
        out.println("hump\t" + p[1] + "\t" + s);
        blocks(level, p[2], false);
      }
      case "tap" -> {
        // tap nbt 手上的东西 蹲着 坐着：右键它，变成什么样，手上剩什么，骑上去了没有
        ciq e = camel(level, p[1]);
        e.a_(100.5, 200, 100.5);
        me.a_(100.5, 200, 101.5);
        if (p[4].equals("1")) e.gF();
        me.sneak = p[3].equals("1");
        me.a(buu.a, nbt(p[2]));
        boolean did = me.a(e, bsk.a).a();
        cwq left = me.eZ();
        out.println("tap\t" + String.join(" ", p[1], p[2], p[3], p[4]) + "\t" + did + "," + e.j() + "," + (me.dk() == e) + "," + r(e.eD()) + "," + (e.gv() ? 1 : 0) + "," + state(e) + "\t" + (left.f() ? "-" : left.h() + "*" + left.M()));
        down();
        me.a(buu.a, cwq.j);
      }
      case "off" -> {
        // off 名字 方块 x,y,z,朝向 坐着：骑着的人下来站哪
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        ciq h = camel(level, "-");
        h.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        if (p[4].equals("1")) h.gF();
        out.println("off\t" + p[1] + "\t" + v3(h.b((bvi) me)));
        blocks(level, p[2], false);
      }
      case "measure" -> {
        ciq e = camel(level, p[1]);
        if (p[2].equals("1")) e.gF();
        out.println("measure\t" + p[1] + " " + p[2] + "\t" + e.dq() + "," + e.dr() + "," + e.cS() + "," + r(e.i(bwq.s)) + "," + r(e.i(bwq.v)) + "," + r(e.i(bwq.B)) + "," + r(e.i(bwq.o)));
      }
      case "bump" -> {
        // bump 多少血 坐着：挨一下，还坐着没有
        ciq e = camel(level, "-");
        e.gF();
        e.a(level, damage("generic", null, null), Float.parseFloat(p[1]));
        out.println("bump\t" + p[1] + "\t" + (e.gv() ? 1 : 0) + "," + (e.gE() ? 1 : 0) + "," + r(e.eD()));
      }
      default -> mounts(level, p, out);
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
          else camels(level, p, out);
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
