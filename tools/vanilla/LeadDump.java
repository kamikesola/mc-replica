import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v51：拴绳、羊驼、雪傀儡、流浪商人多久来一次（tools/vanilla/make-lead-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   bvg Leashable：b(bum, boolean) 牵上、P_() 牵着没有、D() 谁牵着、a(bum) 离得近的时候跟过来
 *   cjg Llama：gw() 力气、a(cjg) 排到它后面、he() 排着队、hf() 前面是谁、a(bvi, float) 吐口水；ccn 排队的目标（b() 要不要排、c() 接不接着排）；cjl TraderLlama
 *   chx SnowGolem：d_() 每 tick、a(bvi, float) 扔雪球；cor WanderingTraderSpawner：a(ard, boolean, boolean) 每 tick，j、k、l 是倒数、多久、可能多大，h 随机数
 */
public class LeadDump extends CamelDump {
  /** 自己哪也不想去，也不往牵着它的人那边走：只剩绳子拽 */
  static class Idle extends cjg {
    Idle(dgj l) { super((but<? extends cjg>) TYPES.get("llama"), l); }
    protected void E() {}
    public void a(bum e) {}
  }
  static cjg llama(ard level, String nbt) throws Exception {
    cjg e = new Idle(level);
    if (!nbt.equals("-")) e.g((tq) uo.a(nbt));
    return e;
  }
  static String more(cjg e) { return state(e) + "Strength=" + e.gw() + ",Coat=" + e.gF().a() + ","; }

  static void leads(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    if (me == null) me = new Rider(level);
    down();
    me.sneak = false;
    switch (p[0]) {
      case "pull" -> {
        // pull 名字 方块 x,y,z,朝向 每 tick 牵着它的人在哪
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        cjg e = llama(level, "-");
        e.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        e.q(e.dL());
        e.r(e.dL());
        String[] go = p[4].split(";");
        String[] h0 = go[0].split(",");
        me.a_(d(h0[0]), d(h0[1]), d(h0[2]));
        e.b((bum) me, true);
        StringBuilder s = new StringBuilder();
        for (String k : go) {
          String[] q = k.split(",");
          me.a_(d(q[0]), d(q[1]), d(q[2]));
          e.bz();
          e.h();
          s.append(v3(e.dt()) + "," + v3(e.dy()) + "," + (e.aJ() ? 1 : 0) + "," + (e.P_() ? 1 : 0) + "," + e.Z).append(';');
        }
        out.println("pull\t" + p[1] + "\t" + s);
        blocks(level, p[2], false);
      }
      case "tap" -> {
        // tap nbt 手上的东西 蹲着 种子
        cjg e = llama(level, p[1]);
        e.a_(100.5, 200, 100.5);
        me.a_(100.5, 200, 101.5);
        me.sneak = p[3].equals("1");
        me.a(buu.a, nbt(p[2]));
        seed(e, java.lang.Long.parseLong(p[4]));
        String before = more(e);
        boolean did = me.a(e, bsk.a).a();
        cwq left = me.eZ();
        out.println("tap\t" + String.join(" ", p[1], p[2], p[3], p[4]) + "\t" + before + "\t" + more(e) + "\t" + did + "\t" + (left.f() ? "-" : left.h() + "*" + left.M()) + "\t" + (me.dk() == e));
        down();
        me.a(buu.a, cwq.j);
      }
      case "foal" -> {
        cjg a = llama(level, p[1]), b = llama(level, p[2]);
        seed(a, java.lang.Long.parseLong(p[3]));
        cjg c = (cjg) ((bud) a).a(level, (bud) b);
        out.println("foal\t" + String.join(" ", p[1], p[2], p[3]) + "\t" + attrs(c) + "\t" + more(c));
      }
      case "born" -> {
        // born 种子：刚刷出来力气多大、多少血
        cjg e = llama(level, "-");
        seed(e, java.lang.Long.parseLong(p[1]));
        level.H_().b(java.lang.Long.parseLong(p[1]));
        e.a((dha) level, level.d_(e.dv()), bus.a, null);
        out.println("born\t" + p[1] + "\t" + e.gw() + "," + r(e.i(bwq.s)));
      }
      case "fall" -> {
        cjg e = llama(level, p[1]);
        e.a_(100.5, 200, 100.5);
        e.a(Float.parseFloat(p[2]), Float.parseFloat(p[3]), damage("fall", null, null));
        out.println("fall\t" + String.join(" ", p[1], p[2], p[3]) + "\t" + r(e.eD()));
      }
      case "seat" -> {
        // seat nbt 朝向：骑着的人坐在哪
        cjg e = llama(level, p[1]);
        e.a(100.5, 200, 100.5, Float.parseFloat(p[2]), 0f);
        e.r(Float.parseFloat(p[2]));
        e.q(Float.parseFloat(p[2]));
        me.a(e, true);
        e.j((bum) me);
        out.println("seat\t" + p[1] + " " + p[2] + "\t" + r(me.dA() - 100.5) + "," + r(me.dC() - 200) + "," + r(me.dG() - 100.5));
      }
      case "spit", "toss" -> {
        // spit x,y,z,朝向 人在哪：从哪吐出去、多快；然后飞一会儿
        String[] at = p[1].split(","), to = p[2].split(",");
        cmd e = p[0].equals("spit") ? llama(level, "-") : (cmd) make(TYPES.get("snow_golem"), level);
        bvi l = (bvi) e;
        l.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        l.q(Float.parseFloat(at[3]));
        l.r(Float.parseFloat(at[3]));
        me.a_(d(to[0]), d(to[1]), d(to[2]));
        for (bum o : all(level, p[0].equals("spit") ? "llama_spit" : "snowball")) o.at();
        e.a((bvi) me, 1f);
        bum s = all(level, p[0].equals("spit") ? "llama_spit" : "snowball").get(0);
        StringBuilder b = new StringBuilder(v3(s.dt()) + "," + v3(s.dy()));
        for (int i = 0; i < 25 && !s.dQ(); i++) {
          s.h();
          b.append(';').append(v3(s.dt()) + "," + v3(s.dy()) + "," + (s.dQ() ? 1 : 0));
        }
        s.at();
        out.println(p[0] + "\t" + p[1] + " " + p[2] + "\t" + b);
      }
      case "queue" -> {
        // queue 每只：x,z,牵着没有,前面是第几只（-1 没有）：没排队的每一只，现在会跟到谁后面；排着的还接不接着排
        List<cjg> l = new ArrayList<>();
        String[] q = p[1].split(";");
        for (String k : q) {
          String[] a = k.split(",");
          cjg e = llama(level, "-");
          e.a_(d(a[0]), 200, d(a[1]));
          if (a[2].equals("1")) e.b((bum) me, true);
          level.b((bum) e);
          l.add(e);
        }
        for (int i = 0; i < q.length; i++) {
          int f = Integer.parseInt(q[i].split(",")[3]);
          if (f >= 0) l.get(i).a(l.get(f));
        }
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < l.size(); i++) {
          cjg e = l.get(i);
          ccn g = new ccn(e, 2.0999999046325684);
          if (e.he()) s.append(g.c() ? "keep" : "quit");
          else {
            boolean ok = g.b();
            s.append(ok ? l.indexOf(e.hf()) : -1);
            if (ok) e.gH();
          }
          s.append(',');
        }
        for (cjg e : l) e.at();
        out.println("queue\t" + p[1] + "\t" + s);
      }
      case "trail" -> {
        // trail 名字 方块 x,y,z：雪傀儡站在这，哪几格铺上了雪
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        chx e = (chx) make(TYPES.get("snow_golem"), level);
        e.a_(d(at[0]), d(at[1]), d(at[2]));
        e.d_();
        StringBuilder s = new StringBuilder();
        int X = (int) Math.floor(d(at[0])), Yy = (int) Math.floor(d(at[1])), Z = (int) Math.floor(d(at[2]));
        for (int x = -2; x <= 2; x++) for (int y = -1; y <= 1; y++) for (int z = -2; z <= 2; z++) {
          ji c = new ji(X + x, Yy + y, Z + z);
          if (level.a_(c).toString().contains("minecraft:snow}")) { s.append(X + x).append(' ').append(Yy + y).append(' ').append(Z + z).append(';'); level.a(c, parse("air"), 2 | 16); }
        }
        out.println("trail\t" + p[1] + "\t" + s + "\t" + r(e.eD()));
        blocks(level, p[2], false);
      }
      case "visits" -> {
        // visits 种子 多少 tick：没有人在的世界里（没有人也算来过），第几 tick 抽中，那时候可能多大
        ((dgf.a) (Object) level.O().a(dgf.e)).a(true, srv);
        cor c = new cor((evl) get(ard.class, "L", level));
        put(cor.class, "h", c, azh.a(java.lang.Long.parseLong(p[1])));
        put(cor.class, "j", c, 1200);
        put(cor.class, "k", c, 24000);
        put(cor.class, "l", c, 25);
        StringBuilder s = new StringBuilder();
        int n = Integer.parseInt(p[2]);
        for (int i = 1; i <= n; i++) if (c.a(level, true, true) == 1) s.append(i).append(',');
        ((dgf.a) (Object) level.O().a(dgf.e)).a(false, srv);
        out.println("visits\t" + p[1] + " " + p[2] + "\t" + s + "\t" + get(cor.class, "l", c));
      }
      default -> camels(level, p, out);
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
          else leads(level, p, out);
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
