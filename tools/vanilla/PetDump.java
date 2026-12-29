import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v39：马、狼、猫（tools/vanilla/make-pet-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cjd AbstractHorse（cjf Horse、cje Donkey、cji Mule）、cic Wolf、chc Cat、chn Ocelot、bwf TamableAnimal、bud AgeableMob、cgz Animal
 *   cjd：b(int) onPlayerJump、gZ() makeMad、b(ji, dwy) 脚步声、b(bvi) 下来站哪；cdk RunAroundLikeCrazyGoal
 *   bum.f(tq) / g(tq) 存、读 NBT；bum.ae 随机数；azh.a(long) 按种子造一个；coy.a(bum, bsk) 拿手上的东西右键它；coy.bn / bp 左右、前后按了多少
 *   bvi.a(ard, btc, float) 受伤、bvi.a(float, float, btc) 摔；bwf.gt() 传送到主人身边、bwf.a(bvi, bvi) 要不要打它；cie.a(kf, jr) 这个群系的狼是哪种
 */
public class PetDump extends BoatDump {
  static Rider me;
  static class Rider extends Person {
    boolean sneak;
    Rider(dgj l) { super(l); }
    public boolean fY() { return sneak; }
  }
  /** 目标都不要，骑着的时候算自己这边的（原版是客户端算的） */
  static class Steed extends cjf {
    Steed(dgj l) { super((but<? extends cjf>) TYPES.get("horse"), l); }
    protected void E() {}
    public boolean dh() { return true; }
    public void a(avz e, float v, float p) { hear(e, v, p); }
  }
  static class Ass extends cje {
    Ass(dgj l) { super((but<? extends cje>) TYPES.get("donkey"), l); }
    protected void E() {}
    public boolean dh() { return true; }
    public void a(avz e, float v, float p) { hear(e, v, p); }
  }
  static class Dog extends cic {
    Dog(dgj l) { super((but<? extends cic>) TYPES.get("wolf"), l); }
    public bvi ag_() { return aa_() == null ? null : aa_().equals(me.cG()) ? me : null; }
  }
  static class Kitty extends chc {
    Kitty(dgj l) { super((but<? extends chc>) TYPES.get("cat"), l); }
    public bvi ag_() { return aa_() == null ? null : aa_().equals(me.cG()) ? me : null; }
  }
  static bvi pet(String kind, ard level, String nbt) throws Exception {
    bvi e = switch (kind) {
      case "horse" -> new Steed(level);
      case "donkey" -> new Ass(level);
      case "wolf" -> new Dog(level);
      case "cat" -> new Kitty(level);
      default -> (bvi) make(TYPES.get(kind), level);
    };
    if (!nbt.equals("-")) e.g((tq) uo.a(nbt));
    return e;
  }
  static void down() { if (me.dk() != null) me.dk().bP(); }
  static void seed(bum e, long s) throws Exception { put(bum.class, "ae", e, azh.a(s)); }
  static String attrs(bvi e) { return r(e.i(bwq.s)) + "," + r(e.i(bwq.v)) + "," + r(e.i(bwq.o)); }
  static final String[] KEEP = {"Health", "Tame", "Temper", "ChestedHorse", "Sitting", "CollarColor", "InLove", "Age", "ForcedAge", "Trusting", "Variant", "variant"};
  static String state(bvi e) {
    tq t = e.f(new tq());
    StringBuilder s = new StringBuilder();
    for (String k : KEEP) if (t.e(k)) s.append(k + "=" + t.c(k)).append(',');
    if (t.e("Owner")) s.append("Owner=1,");
    if (t.e("SaddleItem")) s.append("Saddle=1,");
    cwq a = e instanceof bvk m ? m.ak() : cwq.j;
    if (!a.f()) s.append("Armor=" + show(a) + ",");
    return s.toString();
  }

  static void pets(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    if (me == null) me = new Rider(level);
    down();
    me.sneak = false;
    switch (p[0]) {
      case "ride" -> {
        // ride 名字 方块 种类 x,y,z,yaw nbt 每 tick：左右,前后,朝向,跳多大（-1 没跳）
        blocks(level, p[2], true);
        String[] at = p[4].split(",");
        cjd h = (cjd) pet(p[3], level, p[5]);
        h.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        me.a(h, true);
        StringBuilder s = new StringBuilder();
        for (String k : p[6].split(";")) {
          String[] q = k.split(",");
          me.bn = Float.parseFloat(q[0]);
          me.bp = Float.parseFloat(q[1]);
          me.v(Float.parseFloat(q[2]));
          int jump = Integer.parseInt(q[3]);
          if (jump >= 0) h.b(jump);
          h.h();
          s.append(v3(h.dt()) + "," + v3(h.dy()) + "," + (h.aJ() ? 1 : 0) + "," + r(h.eD()) + "," + (h.gN() ? 1 : 0)).append(';');
        }
        down();
        out.println("ride\t" + p[1] + "\t" + s);
        blocks(level, p[2], false);
      }
      case "use" -> {
        // use 种类 nbt 手上的东西 蹲着 种子：右键它一下，变成什么样，手上剩什么，骑上去了没有
        bvi e = pet(p[1], level, p[2]);
        e.a_(100.5, 200, 100.5);
        me.a_(100.5, 200, 101.5);
        me.sneak = p[4].equals("1");
        cwq st = nbt(p[3]);
        me.a(buu.a, st);
        String before = state(e);
        seed(e, Long.parseLong(p[5]));
        boolean did = me.a(e, bsk.a).a();
        cwq left = me.eZ();
        out.println("use\t" + String.join(" ", p[1], p[2], p[3], p[4], p[5]) + "\t" + before + "\t" + state(e) + "\t" + did + "\t" + (left.f() ? "-" : left.h() + "*" + left.M() + "!" + left.o()) + "\t" + (me.dk() == e));
        down();
        me.a(buu.a, cwq.j);
      }
      case "foal" -> {
        // foal 爸 nbt 妈 nbt 种子：生出来什么
        bud a = (bud) pet(p[1], level, p[2]), b = (bud) pet(p[3], level, p[4]);
        seed(a, Long.parseLong(p[5]));
        level.H_().b(Long.parseLong(p[5]));
        bud c = a.a(level, b);
        out.println("foal\t" + String.join(" ", p[1], p[2], p[3], p[4], p[5]) + "\t" + TYPES.entrySet().stream().filter(x -> x.getValue() == c.aq()).findFirst().get().getKey() + "\t" + attrs(c) + "\t" + state(c));
      }
      case "roll" -> {
        // roll 种类 种子：刚刷出来是什么样
        bvk e = (bvk) make(TYPES.get(p[1]), level);
        e.a_(100.5, 200, 100.5);
        level.H_().b(Long.parseLong(p[2]));
        seed(e, Long.parseLong(p[2]));
        e.a(level, level.d_(new ji(100, 200, 100)), bus.a, null);
        out.println("roll\t" + p[1] + " " + p[2] + "\t" + attrs(e) + "\t" + state(e));
      }
      case "biomes" -> {
        ke<dhl> reg = registries.e(mc.aI);
        for (dhl b : reg) out.println("biome\t" + reg.b(b) + "\t" + cie.a(registries, reg.e(b)).a().a());
      }
      case "hurt" -> {
        // hurt 种类 nbt 伤害类型 多少
        bvi e = pet(p[1], level, p[2]);
        e.a_(100.5, 200, 100.5);
        e.h(); // 过一 tick，身上的盔甲才算数
        bum by = p[3].equals("mob_attack") ? make(TYPES.get("zombie"), level) : null;
        boolean did = e.a(level, damage(p[3], by, by), Float.parseFloat(p[4]));
        cwq a = ((bvk) e).ak();
        out.println("hurt\t" + String.join(" ", p[1], p[2], p[3], p[4]) + "\t" + did + "," + r(e.eD()) + "," + (a.f() ? "-" : a.h() + "!" + a.o()));
      }
      case "fall" -> {
        bvi e = pet(p[1], level, p[2]);
        e.a_(100.5, 200, 100.5);
        e.a(Float.parseFloat(p[3]), Float.parseFloat(p[4]), damage("fall", null, null));
        out.println("fall\t" + String.join(" ", p[1], p[2], p[3], p[4]) + "\t" + r(e.eD()));
      }
      case "want" -> {
        // want 对方的种类 nbt：主人的狼打不打它
        Dog w = (Dog) pet("wolf", level, "{Owner:[I;0,1,0,2]}");
        out.println("want\t" + p[1] + " " + p[2] + "\t" + w.a(pet(p[1], level, p[2]), me));
      }
      case "buck" -> {
        // buck 种类 脾气 种子：骑上去以后第几 tick 被甩下来 / 驯服了，脾气变成多少
        cjd h = (cjd) pet(p[1], level, "{Temper:" + p[2] + "}");
        h.a_(100.5, 200, 100.5);
        me.a(h, true);
        cdk g = new cdk(h, 1.2);
        seed(h, Long.parseLong(p[3]));
        int n = 0;
        while (n < 3000 && !h.gJ() && me.dk() == h) {
          g.a();
          n++;
        }
        out.println("buck\t" + p[1] + " " + p[2] + " " + p[3] + "\t" + n + "," + h.gJ() + "," + h.gP());
        down();
      }
      case "warp" -> {
        // warp 名字 方块 狼在哪 主人在哪 种子：传送到哪
        blocks(level, p[2], true);
        String[] at = p[3].split(","), o = p[4].split(",");
        Dog w = (Dog) pet("wolf", level, "{Owner:[I;0,1,0,2]}");
        w.a_(d(at[0]), d(at[1]), d(at[2]));
        me.a_(d(o[0]), d(o[1]), d(o[2]));
        seed(w, Long.parseLong(p[5]));
        boolean far = w.gu();
        w.gt();
        out.println("warp\t" + p[1] + "\t" + far + "," + v3(w.dt()));
        blocks(level, p[2], false);
      }
      case "sit" -> {
        // sit 种类 nbt 转到哪：骑着的人脚在哪
        bvi e = pet(p[1], level, p[2]);
        e.a(100.5, 200, 100.5, Float.parseFloat(p[3]), 0f);
        e.n(e.dL());
        e.o(e.dL());
        put(bvi.class, "aX", e, e.dL());
        me.a(e, true);
        e.j(me);
        out.println("sit\t" + p[1] + " " + p[2] + " " + p[3] + "\t" + v3(me.dt()) + "," + e.dq() + "," + e.dr() + "," + e.cS());
        down();
      }
      case "off" -> {
        // off 名字 方块 种类 x,y,z,朝向：骑着的人下来站哪
        blocks(level, p[2], true);
        String[] at = p[4].split(",");
        cjd h = (cjd) pet(p[3], level, "-");
        h.a(d(at[0]), d(at[1]), d(at[2]), Float.parseFloat(at[3]), 0f);
        out.println("off\t" + p[1] + "\t" + v3(h.b((bvi) me)));
        blocks(level, p[2], false);
      }
      case "step" -> {
        // step 种类 踩着什么 骑着没有 走几步：每一步响什么
        cjd h = (cjd) pet(p[1], level, "-");
        h.a_(100.5, 200, 100.5);
        if (p[3].equals("1")) me.a(h, true);
        seed(h, 7);
        heard.clear();
        StringBuilder s = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[4]); i++) {
          up(h, "b", new Class<?>[] {ji.class, dwy.class}, new ji(100, 199, 100), parse(p[2]));
          s.append(String.join("+", heard.stream().filter(x -> !x.contains("breathe")).toList())).append(';');
          heard.clear();
        }
        out.println("step\t" + p[1] + " " + p[2] + " " + p[3] + "\t" + s);
        down();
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
          else pets(level, p, out);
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
