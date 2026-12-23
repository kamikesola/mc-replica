import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v27：史莱姆、女巫、末影人。在原版服务端进程里直接调（tools/vanilla/make-monster-fixture.py 调用），别的 Dump 里写过的帮手直接用。
 *
 * 怪物的 AI 到处是随机数，直接跑两边对不上。这里把生物的随机数换成一条“纸带”（Tape）：一串 0..1 的数循环着用，
 * nextInt(n) = floor(数 × n)。两边用同一条纸带，凡是照着原版写的地方就应该一模一样。纸带只有一个数时连先后顺序都不影响。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   azh RandomSource、cmi Slime（a(int,boolean) setSize、gs() getSize、gu 之类）、cmp Witch（m() 在喝）、clp EnderMan（q(xyz) teleport、a(coy) isBeingStaredBy、x()/c(dwy) 手里的方块）
 *   bvk Mob（h(bvi) setTarget、O_() getTarget、bN 经验）、bum.p 实体 id、bum.a(bum$d) remove、ard.I 玩家列表、eds.a(x,z,种子,987234911) 史莱姆区块
 */
public class MonsterDump extends BrewDump {
  /** 循环着用的随机数 */
  static class Tape implements azh {
    final double[] v;
    int i = 0;
    Tape(double[] v) { this.v = v; }
    static Tape of(String s) {
      String[] p = s.split(",");
      double[] v = new double[p.length];
      for (int i = 0; i < v.length; i++) v[i] = Double.parseDouble(p[i]);
      return new Tape(v);
    }
    double next() { return v[i++ % v.length]; }
    public azh d() { return this; }
    public edg e() { throw new IllegalStateException(); }
    public void b(long s) {}
    public int f() { return (int) (next() * 1000); }
    public int a(int n) { return (int) Math.floor(next() * n); }
    public long g() { return (long) (next() * 1000); }
    public boolean h() { return next() < 0.5; }
    public float i() { return (float) next(); }
    public double j() { return next(); }
    public double k() { return next() * 2 - 1; }
  }

  static double d(String s) { return Double.parseDouble(s); }

  static bvk mob(ard level, String type, String at, String tape) throws Exception {
    bvk e = (bvk) make(TYPES.get(type), level);
    String[] p = at.split(",");
    e.a_(d(p[0]), d(p[1]), d(p[2]));
    if (p.length > 3) {
      float yaw = Float.parseFloat(p[3]);
      e.v(yaw);
      e.aX = yaw;
      e.aZ = yaw;
      e.q(yaw);
      e.r(yaw);
    }
    put(bum.class, "ae", e, Tape.of(tape));
    put(bum.class, "p", e, 1000000 + 2 * n++);
    return e;
  }
  static int n = 0;

  /** 一个 tick：原版 ServerLevel.tickNonPassenger */
  static void tick(ard level, bum e) {
    e.bz();
    e.af++;
    e.h();
  }

  /** 打死了、尸体消失的那一刻（remove(KILLED)） */
  static void slain(bum e) throws Exception {
    Class<?> why = Class.forName("bum$d");
    for (Class<?> c = e.getClass(); c != null; c = c.getSuperclass())
      try {
        Method m = c.getDeclaredMethod("a", why);
        m.setAccessible(true);
        m.invoke(e, why.getEnumConstants()[0]);
        return;
      } catch (NoSuchMethodException x) {
      }
  }

  /** 玩家站在哪、往哪看；put：放进世界的玩家列表里（怪物自己会找他） */
  @SuppressWarnings("unchecked")
  static are stand(ard level, String at, boolean listed) throws Exception {
    are p = player(level);
    String[] q = at.split(",");
    p.a_(d(q[0]), d(q[1]), d(q[2]));
    if (q.length > 3) {
      p.v(Float.parseFloat(q[3]));
      p.w(Float.parseFloat(q[4]));
      p.q(Float.parseFloat(q[3]));
      p.r(Float.parseFloat(q[3]));
    }
    List<are> list = (List<are>) get(ard.class, "I", level);
    list.clear();
    if (listed) list.add(p);
    return p;
  }

  /** indirect_magic（药水砸的）：btd 里签名一样的方法有好几个，按名字挑 */
  static btc indirect(ard level, bum by) throws Exception {
    for (Method m : btd.class.getDeclaredMethods())
      if (m.getParameterCount() == 2 && m.getParameterTypes()[0] == bum.class && m.getParameterTypes()[1] == bum.class && m.getReturnType() == btc.class && Modifier.isPublic(m.getModifiers())) {
        btc s = (btc) m.invoke(level.ak(), by, by instanceof cqd ? null : by);
        if (s.toString().contains("indirectMagic")) return s;
      }
    throw new RuntimeException("没有 indirectMagic");
  }

  static List<bum> all(ard level, String type) {
    List<bum> out = new ArrayList<>();
    for (Object o : level.a((ebi) TYPES.get(type), e -> true)) out.add((bum) o);
    return out;
  }

  static void clear(ard level) {
    for (String t : new String[] {"slime", "splash_potion", "potion", "enderman", "witch", "experience_orb", "item", "arrow"})
      if (TYPES.containsKey(t)) for (bum e : all(level, t)) e.at();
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
          else {
            monster(level, p, out);
            clear(level);
          }
        } catch (Throwable t) {
          System.err.println("ERR " + line);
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

  static void init() throws Exception {
    for (Field f : but.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != but.class) continue;
      f.setAccessible(true);
      TYPES.put(f.get(null).toString().replace("entity.minecraft.", ""), f.get(null));
    }
    for (Object o : (Iterable<?>) djn.q) {
      dwy s = (dwy) o;
      String t = str(s);
      int i = t.indexOf('[');
      STATES.computeIfAbsent(i < 0 ? t : t.substring(0, i), k -> new ArrayList<>()).add(s);
    }
    for (Field f : cwu.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != cwm.class) continue;
      f.setAccessible(true);
      ITEMS.put(f.get(null).toString().replace("minecraft:", ""), (cwm) f.get(null));
    }
    collect(cyq.class, POTIONS);
    collect(btt.class, EFFECTS);
    collect(bwq.class, ATTRS);
  }

  static String r(double v) { return String.valueOf(Math.round(v * 1e6) / 1e6); }
  static String place(bum e) { return r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + "," + r(e.dL()); }

  /** x,y,z,方块;… 摆上（格式和存档一样：minecraft:oak_log[axis=y]，逗号换成 &） */
  static void build(ard level, String s) {
    if (s.equals("-")) return;
    for (String b : s.split(";")) {
      String[] q = b.split(",");
      level.a(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])), parse(q[3].replace("minecraft:", "").replace('&', ',')), 2 | 16);
    }
  }
  static void unbuild(ard level, String s) {
    if (s.equals("-")) return;
    for (String b : s.split(";")) {
      String[] q = b.split(",");
      level.a(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])), parse("air"), 2 | 16);
    }
  }

  static void monster(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "chunk" -> {
        // chunk 种子 x,z;x,z…：是不是史莱姆区块
        StringBuilder b = new StringBuilder();
        for (String c : p[2].split(";")) {
          String[] q = c.split(",");
          b.append(eds.a(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Long.parseLong(p[1]), 987234911L).a(10) == 0 ? 1 : 0);
        }
        out.println("chunk\t" + p[1] + "\t" + p[2] + "\t" + b);
      }
      case "size" -> {
        // size 几：这么大的史莱姆的属性
        cmi s = (cmi) mob(level, "slime", "8.5,-60,8.5", "0.5");
        s.a(Integer.parseInt(p[1]), true);
        out.println("size\t" + p[1] + "\t" + s.eD() + "," + r(s.h(ATTRS.get("movement_speed"))) + "," + r(s.h(ATTRS.get("attack_damage"))) + "," + r(s.dq()) + "," + r(s.dr()) + "," + r(s.dE() - s.dC()) + "," + get(bvk.class, "bN", s));
      }
      case "spawn" -> {
        // spawn 纸带：自己刷出来的多大（finalizeSpawn）
        cmi s = (cmi) mob(level, "slime", "8.5,-60,8.5", "0.5");
        bsj diff = level.d_(new ji(8, -60, 8));
        azh old = (azh) get(dgj.class, "A", level);
        put(dgj.class, "A", level, Tape.of(p[1]));
        s.a(level, diff, bus.values()[0], null);
        put(dgj.class, "A", level, old);
        out.println("spawn\t" + p[1] + "\t" + s.gs() + "\t" + diff.b() + "," + diff.d());
      }
      case "slime" -> {
        // slime 名字 大小 x,y,z,yaw 纸带 tick 玩家(或 -) 方块(或 -)：每 tick 在哪、朝哪、有没有打人
        build(level, p[7]);
        cmi s = (cmi) mob(level, "slime", p[3], p[4]);
        s.a(Integer.parseInt(p[2]), true);
        // 刚出现时想朝哪边原版用的是 Math.random()，这里定成它的朝向
        put(Class.forName("cmi$d"), "l", get(bvk.class, "bP", s), s.dL());
        are pl = p[6].equals("-") ? null : stand(level, p[6], false);
        if (pl != null) s.h((bvi) pl);
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[5]); i++) {
          tick(level, s);
          b.append(place(s)).append(';');
        }
        unbuild(level, p[7]);
        out.println("slime\t" + p[1] + "\t" + b);
      }
      case "split" -> {
        // split 大小 x,y,z 纸带：死了分裂成几只、在哪、多大
        cmi s = (cmi) mob(level, "slime", p[2], p[3]);
        s.a(Integer.parseInt(p[1]), true);
        level.b(s);
        s.x(0f);
        slain(s);
        TreeSet<String> k = new TreeSet<>();
        for (bum e : all(level, "slime")) if (e != s) k.add(((cmi) e).gs() + "@" + place(e) + "/" + ((cmi) e).eD());
        out.println("split\t" + p[1] + "\t" + p[2] + "\t" + p[3] + "\t" + String.join(";", k));
      }
      case "ooze" -> {
        // ooze 旁边有几只：带着渗浆的死了放出几只
        for (int i = 0; i < Integer.parseInt(p[1]); i++) {
          cmi s = (cmi) mob(level, "slime", "8.5,-60,8.5", "0.5");
          s.a(1, true);
          level.b(s);
        }
        bvi pig = living(level, "pig", 8.5, -60, 8.5);
        int before = all(level, "slime").size();
        pig.b(new btr(EFFECTS.get("oozing"), 1000, 0), null);
        pig.x(0f);
        slain(pig);
        StringBuilder b = new StringBuilder();
        List<bum> now = all(level, "slime");
        for (bum e : now) if (((cmi) e).gs() == 2) b.append(r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + ";");
        out.println("ooze\t" + p[1] + "\t" + (now.size() - before) + "\t" + b);
      }
      case "witch" -> {
        // witch 名字 x,y,z 纸带 tick 玩家 玩家的血,效果… 女巫的血,着火 方块：什么时候喝什么、扔什么、扔的速度
        build(level, p[8]);
        cmp w = (cmp) mob(level, "witch", p[2], p[3]);
        String[] me = p[7].split(",");
        w.x(Float.parseFloat(me[0]));
        if (me.length > 1) w.g(Integer.parseInt(me[1]));
        level.b(w);
        are pl = null;
        if (!p[5].equals("-")) {
          pl = stand(level, p[5], false);
          ((Map<?, ?>) get(bvi.class, "bT", pl)).clear();
          String[] q = p[6].split(",");
          pl.x(Float.parseFloat(q[0]));
          for (int i = 1; i < q.length; i++) {
            are pp = pl;
            jr<btp> ef = EFFECTS.get(q[i]);
            quiet(() -> pp.b(new btr(ef, 1000, 0), null));
          }
          w.h((bvi) pl);
        }
        StringBuilder b = new StringBuilder();
        Set<bum> seen = new HashSet<>();
        String last = "";
        for (int i = 1; i <= Integer.parseInt(p[4]); i++) {
          tick(level, w);
          for (String t : new String[] {"splash_potion", "potion"})
            if (TYPES.containsKey(t))
              for (bum e : all(level, t))
                if (seen.add(e)) b.append(i + "!" + text(((cqd) e).l()) + "@" + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + "/" + r(e.dy().d) + "," + r(e.dy().e) + "," + r(e.dy().f) + ";");
          String s = text(w.eZ()) + "|" + r(w.eD()) + "|" + all((bvi) w).replaceAll(",\\d+(?=&|$)", "") + "|" + r(w.h(ATTRS.get("movement_speed")));
          if (!s.equals(last)) b.append(i + "=" + s + ";");
          last = s;
        }
        if (pl != null) ((Map<?, ?>) get(bvi.class, "bT", pl)).clear();
        unbuild(level, p[8]);
        out.println("witch\t" + p[1] + "\t" + b);
      }
      case "resist" -> {
        // resist 伤害类型：打女巫 10 点，还剩多少血（自己造成的不算）
        cmp w = (cmp) mob(level, "witch", "8.5,-60,8.5", "0.5");
        btc src = p[1].equals("magic") ? level.ak().q() : p[1].equals("own") ? indirect(level, w) : p[1].equals("indirect_magic") ? indirect(level, player(level)) : level.ak().p();
        w.a(level, src, 10f);
        out.println("resist\t" + p[1] + "\t" + w.eD() + "\t" + src);
      }
      case "tele" -> {
        // tele x,y,z 往哪x,y,z 方块：末影人能不能传送过去、落在哪
        build(level, p[3]);
        clp e = (clp) mob(level, "enderman", p[1], "0.5");
        String[] q = p[2].split(",");
        boolean ok = (boolean) call(clp.class, "q", e, new Class<?>[] {double.class, double.class, double.class}, d(q[0]), d(q[1]), d(q[2]));
        out.println("tele\t" + p[1] + "\t" + p[2] + "\t" + p[3] + "\t" + ok + "\t" + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()));
        unbuild(level, p[3]);
      }
      case "stare" -> {
        // stare 末影人x,y,z 玩家x,y,z,yaw,pitch 头上 方块
        build(level, p[4]);
        clp e = (clp) mob(level, "enderman", p[1], "0.5");
        are pl = stand(level, p[2], false);
        quiet(() -> pl.a(buu.f, stack(p[3])));
        out.println("stare\t" + p[1] + "\t" + p[2] + "\t" + p[3] + "\t" + p[4] + "\t" + call(clp.class, "a", e, new Class<?>[] {coy.class}, pl));
        quiet(() -> pl.a(buu.f, cwq.j));
        unbuild(level, p[4]);
      }
      case "ender" -> {
        // ender 名字 x,y,z,yaw 纸带 tick 玩家们（tick/x,y,z,yaw,pitch;…）方块：每 tick 有没有盯上、在哪、多快
        build(level, p[6]);
        clp e = (clp) mob(level, "enderman", p[2], p[3]);
        level.b(e);
        String[] acts = p[5].split(";");
        StringBuilder b = new StringBuilder();
        String last = "";
        for (int i = 1; i <= Integer.parseInt(p[4]); i++) {
          for (String x : acts) if (!x.equals("-") && x.split("/")[0].equals("" + i)) stand(level, x.split("/")[1], true);
          tick(level, e);
          String s = (e.O_() != null ? 1 : 0) + "|" + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + "|" + r(e.h(ATTRS.get("movement_speed"))) + "|" + (e.gs() ? 1 : 0) + (e.gt() ? 1 : 0) + "|" + r(e.eD());
          if (!s.equals(last)) b.append(i + "=" + s + ";");
          last = s;
        }
        ((List<?>) get(ard.class, "I", level)).clear();
        unbuild(level, p[6]);
        out.println("ender\t" + p[1] + "\t" + b);
      }
      case "hurt" -> {
        // hurt 名字 怎么伤 纸带：末影人挨这一下掉多少血、有没有躲开（传送了）
        clp e = (clp) mob(level, "enderman", "40.5,-60,40.5", p[3]);
        level.b(e);
        btc src;
        if (p[2].equals("arrow")) {
          cph arrow = new cph(level, 40, -60, 40, new cwq(ITEMS.get("arrow")), null);
          src = level.ak().a((cpf) arrow, (bum) null);
        } else if (p[2].equals("player")) src = level.ak().a((coy) player(level));
        else if (p[2].startsWith("splash_potion")) {
          cqd t = new cqd(level, 40, -60, 40, stack(p[2]));
          src = indirect(level, t);
        } else src = p[2].equals("drown") ? level.ak().i() : level.ak().p();
        boolean ok = e.a(level, src, 3f);
        out.println("hurt\t" + p[1] + "\t" + p[2] + "\t" + p[3] + "\t" + ok + "\t" + e.eD() + "\t" + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + "\t" + src);
      }
      case "take", "put" -> {
        // take / put x,y,z 纸带 方块 手里的：拿起、放下
        build(level, p[3]);
        clp e = (clp) mob(level, "enderman", p[1], p[2]);
        if (!p[4].equals("-")) e.c(parse(p[4].replace("minecraft:", "").replace('&', ',')));
        level.b(e);
        ji at = new ji((int) Math.floor(e.dA()), (int) Math.floor(e.dC()), (int) Math.floor(e.dG()));
        Map<ji, dwy> before = snap(level, at, 4, 3, 5);
        Object goal = Class.forName("clp$" + (p[0].equals("take") ? "d" : "b")).getDeclaredConstructors()[0].newInstance(e);
        boolean can = ((ccg) goal).b();
        ((ccg) goal).a();
        String d = diff(level, before, at);
        restore(level, before);
        unbuild(level, p[3]);
        out.println(p[0] + "\t" + p[1] + "\t" + p[2] + "\t" + p[3] + "\t" + p[4] + "\t" + can + "\t" + (e.x() == null ? "-" : str(e.x())) + "\t" + d);
      }
      case "holdable" -> {
        TreeSet<String> s = new TreeSet<>();
        for (Object o : (Iterable<?>) djn.q) if (((dwy) o).a(awp.ao)) s.add(str((dwy) o).split("\\[")[0].replace("minecraft:", ""));
        out.println("holdable\t" + String.join(" ", s));
      }
      default -> throw new IllegalArgumentException(p[0]);
    }
  }
}
