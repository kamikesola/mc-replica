import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v31：猪灵、猪灵蛮兵、疣猪兽、僵尸疣猪兽。在原版服务端进程里直接调（tools/vanilla/make-piglin-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * “大脑”里到处是随机数，还有自己的随机数生成器（RunOne 打乱顺序用的、感觉错开时间用的），这里全换成纸带。
 * 世界时间也要自己往前走：一个场景的所有 tick 都在同一个服务端任务里跑，时间不动的话“做 30..60 tick”的行为永远做不完。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cnl AbstractPiglin（x(bool) 不会僵尸化、c 在外面待了多久）、cnm Piglin、cnp PiglinBrute、cnn PiglinAi、cng Hoglin、cmr Zoglin、cni HoglinBase
 *   bwk Brain（d 记忆、e 感觉、f 行为、g() 现在的状态）、cem MemoryModuleType、cel ExpirableValue（b() 还剩多久、c() 值）、cfs Sensor（k 还有几 tick 看一次）
 *   bxp GateBehavior（e 是 bzk ShufflingList，它的 b 是随机数）、cep WalkTarget、bvi.aj 无敌时间、bvi.bl 上一下多疼、evl ServerLevelData.a(long) 世界时间
 */
public class PiglinDump extends NetherDump {
  static long clock = 1000;

  static void time(ard level, long t) throws Exception {
    Object data = null;
    for (Class<?> c = level.getClass(); c != null && data == null; c = c.getSuperclass())
      for (Field f : c.getDeclaredFields())
        if (evl.class.isAssignableFrom(f.getType())) { f.setAccessible(true); data = f.get(level); }
    ((evl) data).a(t);
    if (level.ad() != t) throw new RuntimeException("世界时间没改成");
  }

  /** 大脑里的随机数都换成纸带；感觉从下一 tick 开始 */
  static void tame(bvi e, azh tape) throws Exception {
    bwk<?> b = e.eb();
    for (Object s : ((Map<?, ?>) get(bwk.class, "e", b)).values()) put(cfs.class, "k", s, 1L);
    for (Object byActivity : ((Map<?, ?>) get(bwk.class, "f", b)).values())
      for (Object set : ((Map<?, ?>) byActivity).values())
        for (Object o : (Set<?>) set) if (o instanceof bxp) put(bzk.class, "b", get(bxp.class, "e", o), tape);
  }

  /** 假的网络连接：发给玩家的包都扔掉。不走构造函数，直接要一块内存 */
  static class Mute extends asg {
    Mute() { super(null, null, null, null); }
    @Override public void b(yw<?> p) {}
    @Override public void a(yw<?> p, vw l) {}
  }
  static void mute(are pl) throws Exception {
    if (pl.f != null) return;
    Class<?> u = Class.forName("sun.misc.Unsafe");
    Field f = u.getDeclaredField("theUnsafe");
    f.setAccessible(true);
    pl.f = (Mute) u.getMethod("allocateInstance", Class.class).invoke(f.get(null), Mute.class);
    put(asg.class, "g", pl.f, new asb(false)); // 发区块的
  }

  static cwq stack(String s) {
    if (s.equals("-")) return cwq.j;
    String[] p = s.split("\\*");
    cwq st = item(p[0]);
    if (p.length > 1) st.e(Integer.parseInt(p[1]));
    return st;
  }

  /** 种类:x,y,z[:b][:右手][:左手][:胸甲][:家的 x,y,z]；加进世界 */
  static bvk add(ard level, String s, String tape) throws Exception {
    String[] p = s.split(":");
    boolean baby = p.length > 2 && p[2].equals("b");
    String[] own = tape.split("/");
    tape = own[0];
    bvk e = mob(level, p[0], p[1], own[own.length - 1]);
    if (baby) e.a(true);
    if (e instanceof cnl k) k.x(true);
    if (e instanceof cng k) k.x(true);
    if (p.length > 3) e.a(buu.a, stack(p[3]));
    if (p.length > 4) e.a(buu.b, stack(p[4]));
    if (p.length > 5) e.a(buu.e, stack(p[5]));
    if (p.length > 6) { String[] h = p[6].split(","); e.eb().a(cem.b, new jq(level.ai(), new ji(Integer.parseInt(h[0]), Integer.parseInt(h[1]), Integer.parseInt(h[2])))); }
    level.b(e);
    if (e instanceof cnl || e instanceof cng || e instanceof cmr) tame(e, Tape.of(tape));
    return e;
  }

  static final String[] WATCH = {"angry_at", "attack_target", "avoid_target", "admiring_item", "admiring_disabled", "hunted_recently", "celebrate_location", "dancing", "ate_recently", "attack_cooling_down", "pacified", "time_trying_to_reach_admire_item", "disable_walk_to_admire_item", "interaction_target", "breed_target",
      "visible_adult_piglin_count", "visible_adult_hoglin_count", "nearest_repellent", "nearest_visible_wanted_item", "nearest_targetable_player_not_wearing_gold", "nearest_visible_nemesis", "nearest_visible_zombified", "nearest_visible_huntable_hoglin", "nearest_player_holding_wanted_item", "nearest_visible_adult", "nearest_visible_adult_piglin", "nearest_visible_player", "nearest_visible_targetable_player", "hurt_by_entity", "cant_reach_walk_target_since"};

  static String who(Object v, List<bvk> cast, are pl) {
    if (v instanceof UUID u) {
      if (pl.cG().equals(u)) return "p";
      for (int i = 0; i < cast.size(); i++) if (cast.get(i).cG().equals(u)) return "" + i;
      return "?";
    }
    if (v == pl) return "p";
    int i = cast.indexOf(v);
    if (i >= 0) return "" + i;
    if (v instanceof ji b) return b.u() + "," + b.v() + "," + b.w();
    if (v instanceof cld d) return d.l().h().toString().replace("minecraft:", "");
    if (v instanceof Boolean) return "";
    return String.valueOf(v);
  }

  static String mind(bvk e, List<bvk> cast, are pl, int tick) throws Exception {
    bwk<?> b = e.eb();
    TreeMap<String, String> out = new TreeMap<>();
    for (Map.Entry<?, ?> m : ((Map<?, ?>) get(bwk.class, "d", b)).entrySet()) {
      String name = m.getKey().toString().replace("minecraft:", "");
      if (!((Optional<?>) m.getValue()).isPresent()) continue;
      cel<?> v = (cel<?>) ((Optional<?>) m.getValue()).get();
      if (name.equals("walk_target")) out.put("walk", r(((cep) v.c()).b()) + "/" + ((cep) v.c()).c());
      if (name.equals("look_target")) out.put("look", "");
      if (!Arrays.asList(WATCH).contains(name)) continue;
      out.put(name, who(v.c(), cast, pl) + (v.e() ? "@" + (tick + v.b()) : ""));
    }
    StringBuilder s = new StringBuilder(b.g().get().toString().replace("minecraft:", ""));
    for (Map.Entry<String, String> x : out.entrySet()) s.append(" " + x.getKey() + "=" + x.getValue());
    return s.toString();
  }

  /** 按名字和参数找方法，父类里的也算 */
  static Method method(Class<?> c, String n, Class<?>... t) throws Exception {
    for (; c != null; c = c.getSuperclass())
      try {
        Method m = c.getDeclaredMethod(n, t);
        m.setAccessible(true);
        return m;
      } catch (NoSuchMethodException x) {
      }
    throw new NoSuchMethodException(n);
  }

  static void wipe(ard level) {
    for (String t : new String[] {"piglin", "piglin_brute", "hoglin", "zoglin", "zombified_piglin", "wither_skeleton", "cow", "creeper", "item", "arrow", "experience_orb"}) for (bum q : all(level, t)) q.at();
  }

  static void piglin(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "mind" -> {
        // mind 名字 纸带[/每只自己的] tick 玩家x,y,z(或 -)[:gold][:手里] 方块 演员;… 事件(tick>做什么;…)：第 0 个演员每 tick 在想什么
        build(level, p[5]);
        put(dgj.class, "A", level, Tape.of(p[2].split("/")[0]));
        List<bvk> cast = new ArrayList<>();
        List<fbb> home = new ArrayList<>();
        for (String s : p[6].split(";")) {
          bvk e = add(level, s, p[2]);
          cast.add(e);
          home.add(e.dt());
          e.n(0, -0.0784, 0);
          e.d(true);
        }
        String[] ps = p[4].split(":");
        are pl = stand(level, ps[0].equals("-") ? "300,-60,300" : ps[0], false);
        for (buu s : buu.values()) pl.a(s, cwq.j);
        for (int i = 1; i < ps.length; i++) {
          if (ps[i].equals("gold")) pl.a(buu.d, item("golden_leggings"));
          else pl.a(buu.a, stack(ps[i]));
        }
        List<are> list = (List<are>) get(ard.class, "I", level);
        list.clear();
        boolean joined = !ps[0].equals("-");
        for (Field f : bum.class.getDeclaredFields()) if (f.getType().getName().equals("bum$d")) { f.setAccessible(true); f.set(pl, null); }
        mute(pl);
        if (joined) level.a(pl);
        Map<Integer, List<String>> events = new HashMap<>();
        if (p.length > 7) for (String ev : p[7].split(";")) events.computeIfAbsent(Integer.parseInt(ev.split(">")[0]), k -> new ArrayList<>()).add(ev.split(">")[1]);
        StringBuilder b = new StringBuilder();
        String last = "";
        clock = 1000;
        Set<bum> laid = new HashSet<>();
        for (int i = 0; i < Integer.parseInt(p[3]); i++) {
          time(level, ++clock);
          for (String ev : events.getOrDefault(i, List.of())) {
            String[] q = ev.split(":");
            bvk me = cast.get(0);
            switch (q[0]) {
              case "hit" -> {
                bvk to = q.length > 2 ? cast.get(Integer.parseInt(q[2])) : me;
                to.a(level, q[1].equals("p") ? level.ak().a((coy) pl) : level.ak().b((bvi) cast.get(Integer.parseInt(q[1]))), 1f);
              }
              case "gold" -> pl.a(buu.d, q[1].equals("1") ? item("golden_leggings") : cwq.j);
              case "hold" -> pl.a(buu.a, stack(q[1]));
              case "item" -> {
                String[] at = q[2].split(",");
                cld it = new cld(level, d(at[0]), d(at[1]), d(at[2]), stack(q[1]));
                it.n(0, 0, 0);
                it.b(0);
                level.b(it);
                laid.add(it);
              }
              case "give" -> {
                pl.a(bsk.a, stack(q[1]));
                me.b(pl, bsk.a);
              }
              case "die" -> { cast.get(Integer.parseInt(q[1])).y(0f); }
              case "mine" -> cnn.a(level, pl, false);
              case "chest" -> cnn.a(level, pl, true);
              case "move" -> { // 玩家走到别处
                pl.a_(d(q[1].split(",")[0]), d(q[1].split(",")[1]), d(q[1].split(",")[2]));
              }
            }
          }
          for (int k = 0; k < cast.size(); k++) {
            bvk e = cast.get(k);
            if (e.dQ()) continue;
            tick(level, e);
            fbb h = home.get(k);
            e.a_(h.d, h.e, h.f);
            e.n(0, -0.0784, 0); // 站在地上的样子，不然会以为自己悬空，不肯找路
            e.d(true);
          }
          put(bum.class, "aj", pl, 20);
          put(bvi.class, "bl", pl, 1e6f);
          StringBuilder extra = new StringBuilder();
          for (bum q : all(level, "arrow")) {
            extra.append(" arrow=" + v3(q.dt()) + "/" + v3(q.dy()));
            q.at();
          }
          // 它们扔出来的：换来的是随机的，不比是什么，只比从哪往哪扔
          for (bum q : all(level, "item")) {
            if (laid.contains(q)) continue;
            if (((cld) q).l().f()) { q.at(); continue; } // 收进背包剩下的零个，原版也“扔”一下
            extra.append(" toss=" + v3(q.dt()) + "/" + v3(q.dy()));
            q.at();
          }
          bvk me = cast.get(0);
          String now = mind(me, cast, pl, i) + " held=" + text(me.eZ()) + "/" + text(me.fa()) + (me instanceof cnm k ? "/" + k.gt().toString().toLowerCase() : "") + extra;
          b.append(now.equals(last) ? "" : now).append(';');
          last = now;
        }
        if (joined) pl.at();
        list.clear();
        put(dgj.class, "A", level, azh.a());
        unbuild(level, p[5]);
        wipe(level);
        out.println("mind\t" + p[1] + "\t" + b);
      }
      case "want" -> {
        // want 名字 小的吗 右手 左手 胸甲 背包(东西*个,…) 记忆(a 有目标 d 不想看 e 吃过) 看中的东西*个…：想不想捡，每样一个字
        cnm e = (cnm) mob(level, "piglin", "8.5,-60,8.5", "0.5");
        e.a(p[2].equals("1"));
        e.a(buu.a, stack(p[3]));
        e.a(buu.b, stack(p[4]));
        e.a(buu.e, stack(p[5]));
        if (!p[6].equals("-")) for (String s : p[6].split(",")) e.t().b(stack(s));
        if (p[7].contains("a")) e.eb().a(cem.o, living(level, "cow", 10, -60, 8.5));
        if (p[7].contains("d")) e.eb().a(cem.ag, true);
        if (p[7].contains("e")) e.eb().a(cem.av, true);
        StringBuilder b = new StringBuilder();
        for (String s : p[8].split(",")) b.append(cnn.a(e, stack(s)) ? "1" : "0");
        out.println("want\t" + p[1] + "\t" + b);
      }
      case "ram" -> {
        // ram 名字 种类 小的吗 纸带 撞谁x,z：掉几点血、飞多快
        bvk e = mob(level, p[2], "8.5,-60,8.5", "0.5");
        if (p[3].equals("1")) e.a(true);
        put(dgj.class, "A", level, Tape.of(p[4]));
        bvi cow = living(level, "cow", d(p[5].split(",")[0]), -60, d(p[5].split(",")[1]));
        put(bum.class, "ae", cow, Tape.of("0.5"));
        cow.n(0, 0, 0);
        cni.a(level, e, cow);
        put(dgj.class, "A", level, azh.a());
        out.println("ram\t" + p[1] + "\t" + r(cow.eS() - cow.eD()) + "\t" + v3(cow.dy()));
      }
      case "dress" -> {
        // dress 名字 种类 世界的纸带 自己的纸带：刚刷出来是大是小、拿什么、穿什么、多久不打猎
        bvk e = mob(level, p[2], "8.5,-60,8.5", p[4]);
        put(dgj.class, "A", level, Tape.of(p[3]));
        e.a(level, level.d_(new ji(8, -60, 8)), bus.a, null);
        put(dgj.class, "A", level, azh.a());
        String hunt = e instanceof cnm k ? "" + k.eb().e(cem.ah) : "";
        out.println("dress\t" + p[1] + "\t" + e.e_() + "," + text(e.eZ()) + "," + text(e.a(buu.f)) + "," + text(e.a(buu.e)) + "," + text(e.a(buu.d)) + "," + text(e.a(buu.c)) + "," + hunt);
      }
      case "barter" -> {
        // barter 种子：换来什么
        evx t = srv.bc().b(evo.aK);
        evv params = new evv.a(level).a(eym.a, mob(level, "piglin", "8.5,-60,8.5", "0.5")).a(eyl.k);
        StringBuilder b = new StringBuilder();
        for (Object o : t.a(params, Long.parseLong(p[1]))) b.append(all((cwq) o)).append(";");
        out.println("barter\t" + p[1] + "\t" + b);
      }
      case "dance" -> {
        // dance 从 到：每隔 997 tick 看一次，哪几 tick 打赢了会跳舞
        Method m = cnn.class.getDeclaredMethod("a", bvi.class, bvi.class);
        m.setAccessible(true);
        bvk a = mob(level, "piglin", "8.5,-60,8.5", "0.5"), h = mob(level, "hoglin", "9.5,-60,8.5", "0.5");
        long was = level.ad();
        StringBuilder b = new StringBuilder();
        for (long t = Long.parseLong(p[1]); t < Long.parseLong(p[2]); t += 997) {
          time(level, t);
          if ((Boolean) m.invoke(null, a, h)) b.append(t).append(',');
        }
        time(level, was);
        out.println("dance\t" + p[1] + "\t" + b);
      }
      case "turn" -> {
        // turn 名字 种类:x,y,z[:b:右手:左手:胸甲] 背包(或 admire：正看着左手的)：在主世界待着，第几 tick 变、变成什么、拿着什么、身上什么效果、掉了什么
        bvk e = add(level, p[2], "0.5");
        if (e instanceof cnl k) k.x(false);
        if (e instanceof cng k) k.x(false);
        if (p[3].equals("admire")) e.eb().a(cem.ad, true, 1000L); // 正看着金子
        else if (!p[3].equals("-")) for (String s : p[3].split(",")) ((cnm) e).t().b(stack(s));
        int n = 0;
        while (!e.dQ() && n < 400) {
          time(level, ++clock);
          tick(level, e);
          n++;
        }
        StringBuilder b = new StringBuilder(n + "");
        for (String t : new String[] {"zombified_piglin", "zoglin"})
          for (bum q : all(level, t)) {
            bvk z = (bvk) q;
            b.append("|" + t + "," + z.e_() + "," + text(z.eZ()) + "," + text(z.fa()) + "," + text(z.a(buu.e)) + "," + z.fZ() + "|" + all((bvi) z));
          }
        for (bum q : all(level, "item")) b.append("|" + text(((cld) q).l()) + "*" + ((cld) q).l().M());
        wipe(level);
        out.println("turn\t" + p[1] + "\t" + b);
      }
      case "rule" -> nether(level, p, out);
    }
  }

  /** 一件东西：名字、个数、药水、附魔 */
  static String all(cwq st) {
    return text(st) + "*" + st.M() + (st.a(kv.Q) != null ? "~" + st.a(kv.Q).toString().replaceAll(".*minecraft:([a-z_]+).*", "$1") : "") + st.c().toString().replaceAll(".*(soul_speed)[^=]*=(?:>)?(\\d).*", "~$1$2").replaceAll("^(?!~).*$", "");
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
          else piglin(level, p, out);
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
