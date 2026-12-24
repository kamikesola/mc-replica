import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v30：僵尸猪灵、凋灵骷髅、岩浆怪、恶魂。在原版服务端进程里直接调（tools/vanilla/make-nether-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cmu ZombifiedPiglin（ce 第一声、ck 过多久喊同伴、a() 还记仇多少 tick）、cmq WitherSkeleton、cly MagmaCube、clt Ghast（clt$a 看、clt$b 移动、clt$c 开火、clt$d 飘）
 *   cpp LargeFireball、cps ProjectileDeflection（c 是 AIM_DEFLECT）、cdy HurtByTargetGoal、dgx PotentialCalculator、bwe SpawnPlacements、dou NetherPortalBlock
 */
public class NetherDump extends FortressDump {
  static ccg goal(String cls, Object e) throws Exception {
    Constructor<?> c = Class.forName(cls).getDeclaredConstructors()[0];
    c.setAccessible(true);
    return (ccg) c.newInstance(e);
  }
  static fbb vec(String s) {
    String[] p = s.split(",");
    return new fbb(d(p[0]), d(p[1]), d(p[2]));
  }
  static String v3(fbb v) { return r(v.d) + "," + r(v.e) + "," + r(v.f); }

  static void nether(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "stats" -> {
        // stats 种类：finalizeSpawn 以后的血、护甲、攻击、速度、跟踪距离、经验、大小、眼高、手里拿着什么
        bvk e = mob(level, p[1], "8.5,-60,8.5", "0.99");
        if (e instanceof cmi s) s.a(2, true);
        else e.a(level, level.d_(new ji(8, -60, 8)), bus.a, null);
        double atk = p[1].equals("ghast") ? -1 : e.h(bwq.c);
        if (e instanceof cly c) { Method m = cly.class.getDeclaredMethod("gp"); m.setAccessible(true); atk = (float) m.invoke(c); }
        out.println("stats\t" + p[1] + "\t" + r(e.eS()) + "," + r(e.h(bwq.a)) + "," + r(atk) + "," + r(e.h(bwq.v)) + "," + r(e.h(bwq.m)) + "," + get(bvk.class, "bN", e) + "," + r(e.dq()) + "," + r(e.dr()) + "," + r(e.dE() - e.dC()) + "\t" + text(e.eZ()));
      }
      case "cube" -> {
        // cube 名字 大小 x,y,z,yaw 纸带 tick 玩家(或 -) 方块(或 -)：每 tick 在哪、还剩多少血
        build(level, p[7]);
        cly s = (cly) mob(level, "magma_cube", p[3], p[4]);
        s.a(Integer.parseInt(p[2]), true);
        put(Class.forName("cmi$d"), "l", get(bvk.class, "bP", s), s.dL());
        are pl = p[6].equals("-") ? null : stand(level, p[6], false);
        if (pl != null) s.h((bvi) pl);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[5]); i++) {
          tick(level, s);
          b.append(place(s)).append(',').append(r(s.bX)).append(';');
        }
        unbuild(level, p[7]);
        out.println("cube\t" + p[1] + "\t" + r(s.eD()) + "\t" + b);
      }
      case "ghast" -> {
        // ghast 名字 它在哪 玩家在哪(或 -) 纸带 tick 方块：整只跑起来，每 tick 在哪、睁没睁眼、吐了什么
        build(level, p[6]);
        clt e = (clt) mob(level, "ghast", p[2], p[4]);
        are pl = p[3].equals("-") ? null : stand(level, p[3], false);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[5]); i++) {
          if (pl != null) e.h((bvi) pl);
          tick(level, e);
          b.append(place(e)).append(e.m() ? ",1" : ",0");
          for (bum q : all(level, "fireball")) {
            b.append("!" + v3(q.dt()) + "/" + v3(q.dy()));
            q.at();
          }
          b.append(';');
        }
        unbuild(level, p[6]);
        out.println("ghast\t" + p[1] + "\t" + b);
      }
      case "float" -> {
        // float 名字 它在哪 纸带 次数 方块：只跑“挑地方”和“往那边推”，每次之后的速度、想去哪
        build(level, p[5]);
        clt e = (clt) mob(level, "ghast", p[2], p[3]);
        ccg g = goal("clt$d", e);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[4]); i++) {
          if (g.b()) g.d();
          e.N().a();
          b.append(v3(e.dy()) + (e.N().b() ? "/" + r(e.N().d()) + "," + r(e.N().e()) + "," + r(e.N().f()) : "/-") + ";");
        }
        unbuild(level, p[5]);
        out.println("float\t" + p[1] + "\t" + b);
      }
      case "anger" -> {
        // anger 名字 玩家在哪 纸带 盯多少 tick 一共多少 tick 小的吗 方块：每 tick 还记仇多久、多久喊人、走多快、算不算玩家打的
        build(level, p[7]);
        cmu e = (cmu) mob(level, "zombified_piglin", "8.5,-60,8.5", p[3]);
        e.a(p[6].equals("1"));
        are pl = stand(level, p[2], false);
        Method m = cmu.class.getDeclaredMethod("a", ard.class);
        m.setAccessible(true);
        e.h((bvi) pl);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[5]); i++) {
          if (i == Integer.parseInt(p[4])) e.h((bvi) null);
          e.af++;
          e.Q().a();
          m.invoke(e, level);
          b.append(e.a() + "," + get(cmu.class, "ck", e) + "," + r(e.h(bwq.v)) + ";");
        }
        unbuild(level, p[7]);
        out.println("anger\t" + p[1] + "\t" + b);
      }
      case "gang" -> {
        // gang 名字 别的猪灵在哪;… 看得见吗：打了中间那只，哪些跟着上
        cmu e = (cmu) mob(level, "zombified_piglin", "8.5,-60,8.5", "0.5");
        level.b(e);
        List<cmu> more = new ArrayList<>();
        for (String at : p[2].split(";")) {
          cmu o = (cmu) mob(level, "zombified_piglin", at, "0.5");
          level.b(o);
          more.add(o);
        }
        are pl = stand(level, "10.5,-60,8.5", false);
        e.af = 5; // 刚出生的那一 tick 挨打不算
        e.a(level, level.ak().a((coy) pl), 1f);
        ccg g = new cdy(e, new Class[0]).a(new Class[0]);
        if (g.b()) g.d();
        StringBuilder b = new StringBuilder(e.O_() != null ? "1" : "0");
        for (cmu o : more) b.append(o.O_() != null ? "1" : "0");
        for (bum q : all(level, "zombified_piglin")) q.at();
        out.println("gang\t" + p[1] + "\t" + b);
      }
      case "ball" -> {
        // ball 名字 从哪 速度 第几 tick 被打回去 往哪看yaw,pitch tick 方块：每 tick 在哪、多快；没了就停
        build(level, p[7]);
        clt e = (clt) mob(level, "ghast", "8.5,20,8.5", "0.5");
        cpp q = new cpp(level, e, vec(p[3]), 1);
        q.a_(d(p[2].split(",")[0]), d(p[2].split(",")[1]), d(p[2].split(",")[2]));
        level.b(q);
        are pl = stand(level, "100,-60,100," + p[5], false);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[6]) && !q.dQ(); i++) {
          if (i == Integer.parseInt(p[4])) q.a(cps.c, pl, pl, true);
          tick(level, q);
          b.append(v3(q.dt()) + "," + v3(q.dy()) + ";");
        }
        boolean gone = q.dQ();
        if (!gone) q.at();
        for (int x = 0; x < 20; x++) for (int y = -61; y < -40; y++) for (int z = 0; z < 20; z++) if (y > -61) level.a(new ji(x, y, z), parse("air"), 2 | 16);
        out.println("ball\t" + p[1] + "\t" + gone + "\t" + b);
      }
      case "gate" -> {
        // gate 名字 难度 纸带 挑中哪一格 方块：传送门随机刻以后，僵尸猪灵在哪、多久不能再进门
        build(level, p[5]);
        srv.a(bsi.valueOf(p[2].toUpperCase()), true);
        ji at = at(p[4]);
        dwy s = level.a_(at);
        ((dgf.a) level.O().a(dgf.e)).a(true, srv);
        s.b(level, at, Tape.of(p[3]));
        ((dgf.a) level.O().a(dgf.e)).a(false, srv);
        StringBuilder b = new StringBuilder();
        for (bum q : all(level, "zombified_piglin")) {
          b.append(r(q.dA()) + "," + r(q.dC()) + "," + r(q.dG()) + "," + q.aC());
          q.at();
        }
        srv.a(bsi.c, true);
        unbuild(level, p[5]);
        out.println("gate\t" + p[1] + "\t" + b);
      }
      case "rule" -> {
        // rule 种类 难度 脚下 脚 纸带：能站吗、规矩过不过（自己刷、刷怪笼）
        ji at = new ji(8, -50, 8);
        level.a(at.e(), parse(p[3]), 2 | 16);
        level.a(at, parse(p[4]), 2 | 16);
        srv.a(bsi.valueOf(p[2].toUpperCase()), true);
        but<?> t = (but<?>) TYPES.get(p[1]);
        String o = (bwe.a(t, level, at) ? "1" : "0") + (bwe.a((but) t, level, bus.a, at, Tape.of(p[5])) ? "1" : "0") + (bwe.a((but) t, level, bus.c, at, Tape.of(p[5])) ? "1" : "0");
        srv.a(bsi.c, true);
        level.a(at, parse("air"), 2 | 16);
        level.a(at.e(), parse("air"), 2 | 16);
        out.println("rule\t" + String.join(" ", Arrays.copyOfRange(p, 1, 6)) + "\t" + o);
      }
      case "field" -> {
        // field 名字 x,y,z,电荷;… 新来的x,y,z,电荷
        dgx f = new dgx();
        for (String c : p[2].split(";")) {
          String[] q = c.split(",");
          f.a(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])), d(q[3]));
        }
        String[] q = p[3].split(",");
        out.println("field\t" + p[1] + "\t" + f.b(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])), d(q[3])));
      }
      case "strike" -> {
        // strike 名字 难度 小的吗：猪被雷劈
        srv.a(bsi.valueOf(p[2].toUpperCase()), true);
        chq pig = (chq) mob(level, "pig", "8.5,-60,8.5,90", "0.5");
        if (p[3].equals("1")) pig.a(true);
        level.b(pig);
        bvh bolt = (bvh) make(TYPES.get("lightning_bolt"), level);
        pig.a(level, bolt);
        StringBuilder b = new StringBuilder(pig.dQ() + "," + r(pig.eD()));
        for (bum q : all(level, "zombified_piglin")) {
          cmu z = (cmu) q;
          b.append(";" + place(z) + "," + r(z.eD()) + "," + z.e_() + "," + z.fZ() + "," + text(z.eZ()));
          z.at();
        }
        if (!pig.dQ()) pig.at();
        srv.a(bsi.c, true);
        out.println("strike\t" + p[1] + "\t" + b);
      }
      case "slash" -> {
        // slash 种类 小的吗：手里拿着武器打一头羊：掉几点血、身上多了什么
        bvk e = mob(level, p[1], "8.5,-60,8.5", "0.99");
        e.a(level, level.d_(new ji(8, -60, 8)), bus.a, null);
        // 刚拿到手里的武器，下一 tick 才算进攻击力（collectEquipmentChanges）
        tick(level, e);
        bvi cow = living(level, "iron_golem", 9.5, -60, 8.5);
        e.c(level, (bum) cow);
        out.println("slash\t" + p[1] + "\t" + r(cow.eS() - cow.eD()) + "\t" + all(cow));
      }
      case "held" -> {
        // held 名字 种类 抢夺几级 纸带：手里的东西掉不掉、还剩多少耐久
        bvk e = mob(level, p[2], "8.5,-60,8.5", "0.99");
        e.a(level, level.d_(new ji(8, -60, 8)), bus.a, null);
        for (bum q : all(level, "item")) q.at();
        put(bum.class, "ae", e, Tape.of(p[4]));
        are pl = stand(level, "10.5,-60,8.5", false);
        pl.a(buu.a, p[3].equals("0") ? cwq.j : cwq.a((jt.a) level.K_(), (tq) uo.a("{id:'minecraft:diamond_sword',count:1,components:{'minecraft:enchantments':{levels:{'minecraft:looting':" + p[3] + "}}}}")));
        Method m = bvk.class.getDeclaredMethod("a", ard.class, btc.class, boolean.class);
        m.setAccessible(true);
        m.invoke(e, level, level.ak().a((coy) pl), true);
        StringBuilder b = new StringBuilder();
        for (bum q : all(level, "item")) {
          cwq st = ((cld) q).l();
          b.append(st.toString().replaceAll(".*minecraft:", "") + "," + st.o());
          q.at();
        }
        pl.a(buu.a, cwq.j);
        out.println("held\t" + p[1] + "\t" + b);
      }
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
          else nether(level, p, out);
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
