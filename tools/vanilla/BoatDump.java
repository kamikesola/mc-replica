import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v38：船、盾牌、三叉戟（tools/vanilla/make-boat-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cqv AbstractBoat（cqz Boat、cro Raft）：a(boolean×4) 按着哪些键、Q() controlBoat、aF 现在在哪（水里 / 水下 / 流水下 / 地上 / 空中）、m 桨转到哪、p 转得多快
 *   cqe ThrownTrident（h 打中过了、a inGroundTime）、cyj TridentItem（a(cwq, dgj, bvi, int) 松手）、cxs ShieldItem
 *   bvi.i(btc) isDamageSourceBlocked、bvi.by useItem、bvi.bz useItemRemaining、coy.z(float) 盾牌掉耐久、btc DamageSource(类型, 直接打的, 主人)
 */
public class BoatDump extends SoundDump {
  /** 开船的人在的话，把船当成他那边算（原版是客户端算的）：漂完、走之前，照着按键推一把 */
  static class Craft extends cqz {
    boolean[] keys;
    @SuppressWarnings("unchecked")
    Craft(String type, dgj l) { super((but<? extends cqz>) TYPES.get(type), l, () -> ITEMS.get("oak_boat")); }
    public boolean dh() { return true; }
    public void a(bvm t, fbb v) {
      if (keys != null) try {
        a(keys[0], keys[1], keys[2], keys[3]);
        method(cqv.class, "Q").invoke(this);
      } catch (Exception e) { throw new RuntimeException(e); }
      super.a(t, dy());
    }
  }
  static class Wet extends Person {
    boolean wet;
    Wet(dgj l) { super(l); }
    public boolean bk() { return wet; }
  }
  static cwq nbt(String s) throws Exception { return s.equals("-") ? cwq.j : cwq.a((jt.a) registries, (tq) uo.a(s)); }
  static btc damage(String type, bum direct, bum owner) throws Exception {
    ke<bte> reg = registries.e(mc.s);
    return new btc(reg.e(reg.a(akv.a(type))), direct, owner);
  }
  static String r(double v) { return "" + v; }

  static void boat(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "boat" -> {
        // boat 名字 方块 x,y,z,yaw 速度 几个乘客 每 tick 按着什么（lrfb 里的字母，没有是 -）
        blocks(level, p[2], true);
        String[] at = p[3].split(","), v = p[4].split(",");
        Craft b = new Craft("oak_boat", level);
        b.p(d(at[0]), d(at[1]), d(at[2]));
        b.v(Float.parseFloat(at[3]));
        b.i(new fbb(d(v[0]), d(v[1]), d(v[2])));
        if (!p[5].equals("0")) new Person(level).a(b, true);
        StringBuilder s = new StringBuilder();
        for (String k : p[6].split(";")) {
          b.keys = p[5].equals("0") ? null : new boolean[] {k.contains("l"), k.contains("r"), k.contains("f"), k.contains("b")};
          b.h();
          float[] m = (float[]) get(cqv.class, "m", b);
          s.append(String.join(",", v3(b.dt()), r(b.dL()), r((Float) get(cqv.class, "p", b)), v3(b.dy()), "" + ((Enum<?>) get(cqv.class, "aF", b)).ordinal(), b.aJ() ? "1" : "0", r(m[0]), r(m[1]))).append(';');
        }
        out.println("boat\t" + p[1] + "\t" + s);
        blocks(level, p[2], false);
      }
      case "seat" -> {
        // seat 船的种类 转到哪 坐着谁（逗号分开）：每个坐在哪；下船站哪（没有方块）
        cqv b = (cqv) make(TYPES.get(p[1]), level);
        b.p(100.5, 200, 100.5);
        b.v(Float.parseFloat(p[2]));
        StringBuilder s = new StringBuilder();
        List<bum> all = new ArrayList<>();
        for (String who : p[3].split(",")) {
          bum e = who.equals("player") ? new Person(level) : make(TYPES.get(who), level);
          e.a(b, true);
          all.add(e);
        }
        for (bum e : all) {
          b.j(e);
          s.append(v3(e.dt())).append(';');
        }
        for (bum e : all) if (e instanceof bvi l) {
          l.v(Float.parseFloat(p[2]) + 30);
          s.append(v3(b.b(l))).append(';');
        }
        out.println("seat\t" + String.join(" ", p[1], p[2], p[3]) + "\t" + s);
      }
      case "nudge" -> {
        // nudge 差多远（x z）：两头牛叠着，互相推一下，各得到多少速度
        bum a = make(TYPES.get("cow"), level), b = make(TYPES.get("cow"), level);
        a.a_(100.5, 200, 100.5);
        b.a_(100.5 + d(p[1]), 200, 100.5 + d(p[2]));
        a.h(b);
        out.println("nudge\t" + p[1] + " " + p[2] + "\t" + v3(a.dy()) + "," + v3(b.dy()));
      }
      case "attach" -> {
        // attach 种类：坐着的时候往下沉多少，多宽多高
        bum e = p[1].equals("player") ? new Person(level) : make(TYPES.get(p[1]), level);
        out.println("attach\t" + p[1] + "\t" + e.l((bum) null).e + "," + e.dq() + "," + e.dr());
      }
      case "leave" -> {
        // leave 名字 方块 船在哪（x,y,z,朝向） 谁 它朝哪：下船站哪
        blocks(level, p[2], true);
        String[] at = p[3].split(",");
        Craft b = new Craft("oak_boat", level);
        b.p(d(at[0]), d(at[1]), d(at[2]));
        b.v(Float.parseFloat(at[3]));
        bvi e = p[4].equals("player") ? new Person(level) : (bvi) make(TYPES.get(p[4]), level);
        e.v(Float.parseFloat(p[5]));
        out.println("leave\t" + p[1] + "\t" + v3(b.b(e)) + "," + e.dr());
        blocks(level, p[2], false);
      }
      case "strike" -> {
        // strike 名字 nbt 打谁 离多远：扔出去打中它，每 tick 三叉戟在哪、多快、打中过没有，它剩多少血
        String[] at = {"0.5", "-48.5", "0.5"};
        blocks(level, "0,-51,0,stone;0,-51,3,stone", true);
        Person me = new Person(level);
        me.a_(0.5, -50, 0.5);
        bvi z = (bvi) make(TYPES.get(p[3]), level);
        z.a_(0.5, -50, 0.5 + d(p[4]));
        level.b(z);
        cqe t = new cqe(level, me, nbt(p[2]));
        t.a_(0.5, -49.2, 1.5);
        t.c(0, 0, 1, 2.5f, 0f);
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < 12; i++) {
          t.h();
          s.append(v3(t.dt()) + "," + v3(t.dy()) + "," + get(cqe.class, "h", t) + "," + z.eD()).append(';');
        }
        z.at();
        out.println("strike\t" + p[1] + "\t" + s);
        blocks(level, "0,-51,0,stone;0,-51,3,stone", false);
      }
      case "impale" -> {
        // impale 几级 打谁：8 点变成几点
        bum v = make(TYPES.get(p[2]), level);
        out.println("impale\t" + p[1] + " " + p[2] + "\t" + ddc.a(level, nbt("{id:trident,count:1,components:{enchantments:{levels:{impaling:" + p[1] + "}}}}"), v, damage("trident", v, v), 8f));
      }
      case "block" -> {
        // block 种类 朝哪 举了多久 直接打的东西在哪 伤害 谁打的（- 没有） 盾的 nbt：挡没挡住，剩多少血，盾还剩多少耐久，盾歇没歇
        Person me = new Person(level);
        me.a_(100.5, 200, 100.5);
        me.v(Float.parseFloat(p[2]));
        me.q(Float.parseFloat(p[2]));
        me.a(buu.a, nbt(p[7]));
        me.c(bsk.a);
        put(bvi.class, "bz", me, 72000 - Integer.parseInt(p[3]));
        String[] q = p[4].split(",");
        bum by = p[6].equals("-") ? null : p[6].equals("arrow") ? make(TYPES.get("arrow"), level) : make(TYPES.get(p[6].split(":")[0]), level);
        if (by != null) by.a_(d(q[0]), d(q[1]), d(q[2]));
        if (p[6].contains(":")) ((bvi) by).a(buu.a, nbt("{id:" + p[6].split(":")[1] + ",count:1}"));
        btc src = damage(p[1], by, by instanceof bvi ? by : null);
        boolean stops = me.i(src);
        boolean hurt = me.a(level, src, Float.parseFloat(p[5]));
        cwq left = me.eZ();
        out.println("block\t" + String.join(" ", p[1], p[2], p[3], p[4], p[5], p[6], p[7]) + "\t" + stops + "," + hurt + "," + me.eD() + "," + (left.f() ? "gone" : "" + left.o()) + "," + me.gE().a(new cwq(ITEMS.get("shield"))) + "," + (by instanceof bvi ? v3(by.dy()) : "-"));
      }
      case "trident" -> {
        // trident 名字 方块 从哪 速度 nbt 主人在哪 几 tick
        blocks(level, p[2], true);
        String[] at = p[3].split(","), v = p[4].split(","), o = p[6].split(",");
        Person me = new Person(level);
        me.a_(d(o[0]), d(o[1]), d(o[2]));
        cqe t = new cqe(level, me, nbt(p[5]));
        put(cpf.class, "b", t, Class.forName("cpf$a").getEnumConstants()[1]);
        t.a_(d(at[0]), d(at[1]), d(at[2]));
        t.c(d(v[0]), d(v[1]), d(v[2]), (float) Math.sqrt(d(v[0]) * d(v[0]) + d(v[1]) * d(v[1]) + d(v[2]) * d(v[2])), 0f);
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[7]) && !t.dQ(); i++) {
          heard.clear();
          t.h();
          s.append(v3(t.dt()) + "," + v3(t.dy()) + "," + r(t.dL()) + "," + r(t.dN()) + "," + get(cqe.class, "h", t)).append(';');
        }
        out.println("trident\t" + p[1] + "\t" + s);
        blocks(level, p[2], false);
      }
      case "spin" -> {
        // spin 附魔几级 yaw pitch 站在地上 原来的速度 拉了多久 泡着水：推出去多快、站起来多高
        Wet me = new Wet(level);
        me.wet = p[7].equals("1");
        me.a_(100.5, 200, 100.5);
        me.v(Float.parseFloat(p[2]));
        me.w(Float.parseFloat(p[3]));
        me.d(p[4].equals("1"));
        String[] v = p[5].split(",");
        me.i(new fbb(d(v[0]), d(v[1]), d(v[2])));
        cwq st = nbt(p[1].equals("0") ? "{id:trident,count:1}" : "{id:trident,count:1,components:{enchantments:{levels:{riptide:" + p[1] + "}}}}");
        me.a(buu.a, st);
        heard.clear();
        boolean ok = ((cwm) ITEMS.get("trident")).a(st, level, me, 72000 - Integer.parseInt(p[6]));
        out.println("spin\t" + String.join(" ", p[1], p[2], p[3], p[4], p[5], p[6], p[7]) + "\t" + ok + "," + v3(me.dy()) + "," + r(me.dC()) + "," + me.fv() + "," + st.o());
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
          else boat(level, p, out);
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
