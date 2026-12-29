import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v41：凋灵、信标（tools/vanilla/make-wither-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   ckq WitherBoss（bY 无敌还剩几 tick，d 三个头盯着谁，ca / cb 两边的头抬多少、转多少，ce 两边的头第几 tick 再想，cf 闲了几次，cg 还要几 tick 撞碎方块，ck 里 c(dwy) 撞不撞得碎）
 *   cqf WitherSkull（a(boolean) 蓝色的）、cpg AbstractHurtingProjectile、dtl WitherSkullBlock、dtv BeaconBlockEntity（q 几层，l 光柱一段一段）、dtv$a 一段：a 颜色、b 多长
 *   bvi.aX yBodyRot；ckq.a(ard) customServerAiStep
 */
public class WitherDump extends VillageDump {
  /** 目标都不要，只留飞、三个头；想事情之前把随机数换成按种子的 */
  static class Boss extends ckq {
    long seed;
    int n;
    Boss(dgj l) { super((but<? extends ckq>) TYPES.get("wither"), l); }
    protected void E() {}
    protected void a(ard l) {
      try { WitherDump.seed(this, seed + n++); } catch (Exception e) { throw new RuntimeException(e); }
      super.a(l);
    }
  }
  static int[] ints(ckq w, String f) throws Exception { return (int[]) get(ckq.class, f, w); }
  static bvi dummy(ard level, String kind, String at) throws Exception {
    bvk e = (bvk) make(TYPES.get(kind), level);
    String[] q = at.split(",");
    e.g((tq) uo.a("{NoAI:1b,PersistenceRequired:1b}"));
    e.a_(d(q[0]), d(q[1]), d(q[2]));
    level.b(e);
    return e;
  }
  static String skulls(ard level) throws Exception {
    StringBuilder s = new StringBuilder();
    for (bum e : all(level, "wither_skull")) {
      cqf k = (cqf) e;
      s.append(v3(k.dt()) + "," + v3(k.dy()) + "," + (k.v() ? 1 : 0)).append('+');
      k.at();
    }
    return s.toString();
  }

  static void wither(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "fight" -> {
        // fight 名字 方块 凋灵x,y,z,朝向 nbt 速度 难度 种子 tick 主要的目标是第几个 目标：种类@x,y,z;…
        blocks(level, p[2], true);
        srv.a(bsi.valueOf(p[6].toUpperCase()), true);
        String[] at = p[3].split(","), v = p[5].split(",");
        Boss w = new Boss(level);
        w.g((tq) uo.a(p[4]));
        w.seed = Long.parseLong(p[7]);
        w.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        put(bvi.class, "aX", w, w.dL());
        w.i(new fbb(d(v[0]), d(v[1]), d(v[2])));
        level.b(w);
        List<bvi> list = new ArrayList<>();
        if (!p[10].equals("-")) for (String t : p[10].split(";")) list.add(dummy(level, t.split("@")[0], t.split("@")[1]));
        int main = Integer.parseInt(p[9]);
        // 头顶上那两个头随手一挑，是从这个名单里挑的：名单的先后
        StringBuilder order = new StringBuilder();
        for (Object o : level.a(bvi.class, w.cR().c(20, 8, 20))) if (list.contains(o)) order.append(list.indexOf(o)).append(',');
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[8]); i++) {
          if (main >= 0) w.h(list.get(main));
          tick(level, w);
          int[] ce = ints(w, "ce"), cf = ints(w, "cf");
          float[] yaw = w.t(), pitch = w.x();
          StringBuilder ids = new StringBuilder();
          for (int k = 0; k < 3; k++) {
            int id = w.c(k), j = -1;
            for (int q = 0; q < list.size(); q++) if (list.get(q).ar() == id) j = q;
            ids.append(j).append(',');
          }
          s.append(v3(w.dt()) + "," + v3(w.dy()) + "," + (w.aJ() ? 1 : 0) + "," + r(w.dL()) + "," + r((Float) get(bvi.class, "aX", w)) + "," + ids + r(yaw[0]) + "," + r(yaw[1]) + "," + r(pitch[0]) + "," + r(pitch[1]) + "," + ce[0] + "," + ce[1] + "," + cf[0] + "," + cf[1] + "," + r(w.eD()) + "," + w.gs() + "," + skulls(level)).append(';');
        }
        out.println("fight\t" + p[1] + "\t" + order + "\t" + s);
        w.at();
        for (bvi e : list) e.at();
        srv.a(bsi.c, true);
        blocks(level, p[2], false);
      }
      case "hurt" -> {
        // hurt nbt 伤害类型 谁打的 直接打到的 多少
        Boss w = new Boss(level);
        w.g((tq) uo.a(p[1]));
        w.a_(100.5, 200, 100.5);
        bum by = p[3].equals("-") ? null : make(TYPES.get(p[3]), level), direct = p[4].equals("-") ? by : make(TYPES.get(p[4]), level);
        boolean did = w.a(level, damage(p[2], direct, by), Float.parseFloat(p[5]));
        int[] cf = ints(w, "cf");
        out.println("hurt\t" + String.join(" ", p[1], p[2], p[3], p[4], p[5]) + "\t" + did + "," + r(w.eD()) + "," + get(ckq.class, "cg", w) + "," + cf[0]);
      }
      case "tough" -> {
        StringBuilder s = new StringBuilder();
        for (Object o : mb.e) if (!ckq.c(((djn) o).m())) s.append(mb.e.b((djn) o).a()).append(' ');
        out.println("tough\tall\t" + s);
      }
      case "smash" -> {
        // smash 名字 x,y,z：四周全是石头，撞碎哪些
        String[] at = p[2].split(",");
        int x0 = (int) Math.floor(d(at[0])) - 5, y0 = (int) Math.floor(d(at[1])) - 4, z0 = (int) Math.floor(d(at[2])) - 5;
        for (int y = 0; y < 12; y++) for (int z = 0; z < 11; z++) for (int x = 0; x < 11; x++) level.a(new ji(x0 + x, y0 + y, z0 + z), parse("stone"), 2 | 16);
        Boss w = new Boss(level);
        w.a_(d(at[0]), d(at[1]), d(at[2]));
        put(ckq.class, "cg", w, 1);
        w.a(level);
        StringBuilder s = new StringBuilder();
        for (int y = 0; y < 12; y++) for (int z = 0; z < 11; z++) for (int x = 0; x < 11; x++) {
          ji b = new ji(x0 + x, y0 + y, z0 + z);
          if (level.a_(b).l()) s.append((x0 + x) + "," + (y0 + y) + "," + (z0 + z) + ";");
          level.a(b, parse("air"), 2 | 16);
        }
        for (bum e : all(level, "item")) e.at();
        out.println("smash\t" + p[1] + "\t" + s);
      }
      case "fly" -> {
        // fly 名字 蓝色的 方向 tick：头颅怎么飞
        Boss w = new Boss(level);
        w.a_(100.5, 200, 100.5);
        String[] v = p[3].split(",");
        cqf k = new cqf(level, w, new fbb(d(v[0]), d(v[1]), d(v[2])).d());
        k.a_(110.5, 210, 110.5);
        k.a(p[2].equals("1"));
        level.b(k);
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[4]); i++) {
          k.h();
          s.append(v3(k.dt()) + "," + v3(k.dy())).append(';');
        }
        k.at();
        out.println("fly\t" + p[1] + "\t" + s);
      }
      case "hit" -> {
        // hit 种类 难度 凋灵的血：砸中一只，掉多少血、凋零多久；凋灵回多少血
        srv.a(bsi.valueOf(p[2].toUpperCase()), true);
        Boss w = new Boss(level);
        w.x(Float.parseFloat(p[3]));
        w.a_(100.5, 200, 100.5);
        bvi e = dummy(level, p[1], "120.5,200,120.5");
        if (p.length > 4) e.x(Float.parseFloat(p[4]));
        cqf k = new cqf(level, w, new fbb(1, 0, 0));
        k.a_(120.5, 200.5, 120.5);
        up(k, "a", new Class<?>[] {fay.class}, new fay(e));
        tq t = e.f(new tq());
        out.println("hit\t" + String.join(" ", Arrays.copyOfRange(p, 1, p.length)) + "\t" + r(e.eD()) + "," + (t.e("active_effects") ? t.c("active_effects").toString().replace("minecraft:", "") : "-") + "," + r(w.eD()));
        e.at();
        srv.a(bsi.c, true);
      }
      case "call" -> {
        // call 名字 方块 最后放的那个头在哪 难度：叫不叫得出来，在哪、朝哪；剩下哪些方块
        srv.a(bsi.valueOf(p[4].toUpperCase()), true);
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        dtl.a(level, new ji(Integer.parseInt(at[0]), Integer.parseInt(at[1]), Integer.parseInt(at[2])));
        List<bum> l = all(level, "wither");
        StringBuilder s = new StringBuilder(l.isEmpty() ? "-" : v3(l.get(0).dt()) + "," + r(l.get(0).dL()) + "," + r((Float) get(bvi.class, "aX", l.get(0))) + "," + r(((ckq) l.get(0)).eD()) + "," + ((ckq) l.get(0)).gs());
        for (bum e : l) e.at();
        StringBuilder left = new StringBuilder();
        for (String t : p[2].split(";")) {
          String[] q = t.split(",");
          left.append(level.a_(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2]))).l() ? 0 : 1);
        }
        blocks(level, p[2], false);
        srv.a(bsi.c, true);
        out.println("call\t" + p[1] + "\t" + s + "\t" + left);
      }
      case "base" -> {
        // base 名字 方块 x,y,z：几层
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        Method m = dtv.class.getDeclaredMethod("a", dgj.class, int.class, int.class, int.class);
        m.setAccessible(true);
        out.println("base\t" + p[1] + "\t" + m.invoke(null, level, Integer.parseInt(at[0]), Integer.parseInt(at[1]), Integer.parseInt(at[2])));
        blocks(level, p[2], false);
      }
      case "beam" -> {
        // beam 名字 上面的方块（从下往上）：光柱一段一段：颜色*多长
        int x = 300, z = 300, y = 100;
        level.a(new ji(x, y, z), parse("beacon"), 2 | 16);
        String[] up = p[2].split(";");
        for (int i = 0; i < up.length; i++) level.a(new ji(x, y + 1 + i, z), parse(up[i]), 2 | 16);
        dtv b = (dtv) level.c_(new ji(x, y, z));
        for (int i = 0; i < 60; i++) dtv.a(level, new ji(x, y, z), b.m(), b);
        StringBuilder s = new StringBuilder();
        for (Object o : (List<?>) get(dtv.class, "l", b)) s.append((((dtv.a) o).b() & 0xffffff) + "*" + ((dtv.a) o).c()).append(';');
        for (int i = up.length; i >= 0; i--) level.a(new ji(x, y + i, z), parse("air"), 2 | 16);
        out.println("beam\t" + p[1] + "\t" + s);
      }
      case "give" -> {
        // give 层数 第一个 第二个 人离信标 dx,dy,dz：得到什么
        ji at = new ji(100, 200, 100);
        String[] q = p[4].split(",");
        Person one = new Person(level);
        one.a_(100 + d(q[0]), 200 + d(q[1]), 100 + d(q[2]));
        level.b(one);
        Method m = dtv.class.getDeclaredMethod("a", dgj.class, ji.class, int.class, jr.class, jr.class);
        m.setAccessible(true);
        m.invoke(null, level, at, Integer.parseInt(p[1]), effect(p[2]), effect(p[3]));
        tq t = one.f(new tq());
        out.println("give\t" + p[1] + " " + p[2] + " " + p[3] + " " + p[4] + "\t" + (t.e("active_effects") ? t.c("active_effects").toString().replace("minecraft:", "") : "-"));
        one.at();
      }
      case "solid" -> {
        // 光柱过不过得去：挡住的状态（按名字分组，状态不全一样的写明白）；染不染色
        StringBuilder s = new StringBuilder(), c = new StringBuilder();
        for (Object o : djn.q) {
          dwy st = (dwy) o;
          if (st.g() >= 15 && !st.a(djp.I)) s.append(str(st).replace("minecraft:", "")).append(' ');
          if (st.b() instanceof dje k && st == st.b().m()) c.append(str(st).replaceAll("\\[.*", "").replace("minecraft:", "") + "=" + (k.b().d() & 0xffffff)).append(' ');
        }
        out.println("solid\tall\t" + s + "\t" + c);
      }
      default -> throw new RuntimeException(p[0]);
    }
  }
  static jr<btp> effect(String n) { return n.equals("-") ? null : (jr<btp>) mb.d.c(akv.a(n)).get(); }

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
          else wither(level, p, out);
        } catch (Throwable t) {
          Throwable c = t; while (c.getCause() != null) c = c.getCause(); System.err.println("ERR " + line.substring(0, Math.min(100, line.length())) + " " + c + " " + Arrays.toString(c.getStackTrace()).substring(0, 200));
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
