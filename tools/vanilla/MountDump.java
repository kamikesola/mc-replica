import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v49：骑猪、骑炽足兽（tools/vanilla/make-mount-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   chq Pig、cmm Strider、bve ItemBasedSteering、bvf ItemSteerable（a() 加速）
 *   cmm：p() 冷得发抖；bum.j(bum) 把坐着的人放到座位上；cwm.a(dgj, coy, bsk) 拿着东西右键空气
 *   bvi.eD() 血、x(float) 改血；bum.bP() 背上的都下来
 */
public class MountDump extends PetDump {
  /** 目标都不要，骑着的时候算自己这边的（原版是客户端算的） */
  static class Hog extends chq {
    Hog(dgj l) { super((but<? extends chq>) TYPES.get("pig"), l); }
    protected void E() {}
    public boolean dh() { return true; }
    public void a(avz e, float v, float p) { hear(e, v, p); }
  }
  static class Long extends cmm {
    Long(dgj l) { super((but<? extends cmm>) TYPES.get("strider"), l); }
    protected void E() {}
    public boolean dh() { return true; }
    public void a(avz e, float v, float p) { hear(e, v, p); }
  }
  static bvi mount(String kind, ard level, String nbt) throws Exception {
    bvi e = kind.equals("pig") ? new Hog(level) : new Long(level);
    if (!nbt.equals("-")) e.g((tq) uo.a(nbt));
    return e;
  }
  static String stick(String kind) { return kind.equals("pig") ? "{id:carrot_on_a_stick,count:1}" : "{id:warped_fungus_on_a_stick,count:1}"; }

  static void mounts(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    if (me == null) me = new Rider(level);
    down();
    me.sneak = false;
    switch (p[0]) {
      case "trot" -> {
        // trot 名字 方块 种类 x,y,z,yaw nbt 拿着杆子没有 种子 每 tick：朝向,加速
        blocks(level, p[2], true);
        String[] at = p[4].split(",");
        bvi h = mount(p[3], level, p[5]);
        h.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        h.n(h.dL());
        h.o(h.dL());
        seed(h, java.lang.Long.parseLong(p[7]));
        me.a(buu.a, p[6].equals("1") ? nbt(stick(p[3])) : cwq.j);
        me.a(h, true);
        StringBuilder s = new StringBuilder();
        for (String k : p[8].split(";")) {
          String[] q = k.split(",");
          me.v(Float.parseFloat(q[0]));
          int total = -1;
          if (q[1].equals("1") && ((bvf) h).a()) total = h.au().a(h instanceof chq ? (ajy<Integer>) get(chq.class, "bZ", null) : (ajy<Integer>) get(cmm.class, "cd", null));
          heard.clear();
          h.bz(); // 世界每 tick 先记下上一刻在哪，走路的动画按它算
          h.h();
          h.j(me);
          s.append(v3(h.dt()) + "," + v3(h.dy()) + "," + (h.aJ() ? 1 : 0) + "," + (h instanceof cmm c && c.p() ? 1 : 0) + "," + v3(me.dt()) + "," + total + "," + String.join("+", heard.stream().filter(x -> x.contains("step")).toList())).append(';');
        }
        down();
        me.a(buu.a, cwq.j);
        out.println("trot\t" + p[1] + "\t" + s);
        blocks(level, p[2], false);
      }
      case "touch" -> {
        // touch 种类 nbt 手上的东西 蹲着：右键它，变成什么样，手上剩什么，骑上去了没有
        bvi e = mount(p[1], level, p[2]);
        e.a_(100.5, 200, 100.5);
        me.a_(100.5, 200, 101.5);
        me.sneak = p[4].equals("1");
        me.a(buu.a, nbt(p[3]));
        boolean did = me.a(e, bsk.a).a();
        cwq left = me.eZ();
        out.println("touch\t" + String.join(" ", p[1], p[2], p[3], p[4]) + "\t" + did + "," + ((bvy) e).j() + "," + (me.dk() == e) + "," + state(e) + "\t" + (left.f() ? "-" : left.h() + "*" + left.M()));
        down();
        me.a(buu.a, cwq.j);
      }
      case "flick" -> {
        // flick 种类 杆子 用掉多少：骑着它甩一下杆子，杆子还剩多少（用坏了变成什么）
        bvi e = mount(p[1], level, "{Saddle:1b}");
        e.a_(100.5, 200, 100.5);
        cwq st = nbt("{id:" + p[2] + ",count:1,components:{damage:" + p[3] + "}}");
        me.a(buu.a, st);
        if (!p[1].equals("-")) me.a(e, true);
        bsl r1 = st.a(level, me, bsk.a);
        if (r1 instanceof bsl.d ok && ok.d() != null) me.a(buu.a, ok.d());
        cwq left = me.eZ();
        out.println("flick\t" + p[1] + " " + p[2] + " " + p[3] + "\t" + r1.a() + "," + left.h() + "!" + left.o());
        down();
        me.a(buu.a, cwq.j);
      }
      case "drop" -> {
        // drop 名字 方块 种类 x,y,z,朝向 人的朝向：骑着的人下来站哪
        blocks(level, p[2], true);
        String[] at = p[4].split(",");
        bvi h = mount(p[3], level, "-");
        h.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        me.v(Float.parseFloat(p[5]));
        out.println("drop\t" + p[1] + "\t" + v3(h.b((bvi) me)));
        blocks(level, p[2], false);
      }
      case "plunge" -> {
        // plunge 种类 掉在什么上面 多高：没人管的一只，背着一只炽足兽掉下来，各掉多少血
        String under = "0,150,0," + p[2];
        blocks(level, under, true);
        bvi h = mount(p[1], level, "{Health:100f,attributes:[{id:max_health,base:100}]}");
        bvi top = mount("strider", level, "{Health:100f,attributes:[{id:max_health,base:100}]}");
        h.a_(0.5, 150 + d(p[3]), 0.5);
        top.a_(0.5, 152 + d(p[3]), 0.5);
        top.a(h, true);
        h.x(100f);
        top.x(100f);
        int n = 0;
        while (n++ < 200 && h.eD() == 100f && !(h.aJ() && n > 4)) { h.bz(); h.h(); }
        out.println("plunge\t" + p[1] + " " + p[2] + " " + p[3] + "\t" + (100 - h.eD()) + "," + (100 - top.eD()) + "," + h.dC());
        h.bP();
        blocks(level, under, false);
      }
      case "size" -> {
        bvi e = mount(p[1], level, p[2]);
        out.println("size\t" + p[1] + " " + p[2] + "\t" + e.dq() + "," + e.dr() + "," + e.cS() + "," + r(e.i(bwq.s)) + "," + r(e.i(bwq.v)) + "," + r(e.i(bwq.B)));
      }
      default -> pets(level, p, out);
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
          else mounts(level, p, out);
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
