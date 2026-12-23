import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v23：红石电路。在原版服务端进程里直接调（tools/vanilla/make-circuit-fixture.py 调用），别的 Dump 里写过的帮手直接用。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   dwx$a：d(dfo,ji) isRedstoneConductor、p() isSignalSource、a(dfo,ji,jn) getSignal、b(dfo,ji,jn) getDirectSignal、q() hasAnalogOutputSignal、a(dgj,ji) getAnalogOutputSignal
 *   dwr PistonBaseBlock（静态 a(dwy,dgj,ji,jn,boolean,jn) isPushable）、dwu PistonMovingBlockEntity（静态 a(dgj,ji,dwy,dwu) tick）、dwx$a.r() getPistonPushReaction、ard.aa handlingTick
 *   djn.a(dgm,ji,jn) canSupportCenter、djn.c(dfo,ji) canSupportRigidBlock、dwx$a.a(dgm,ji) canSurvive
 *   dwx$a：a(dgj,coy,fax) useWithoutItem、a(dgj,ji,bum) entityInside、a(dgj,dwy,fax,cpr) onProjectileHit
 *   ard.T blockTicks（fcq.a(long,int,BiConsumer) tick）、ard.d(ji,djn) tickBlock、ard.aw() runBlockEvents
 *   djn.b(dwy,dgk,ji) updateFromNeighbourShapes、djn.a(dgj,ji,dwy,bvi,cwq) setPlacedBy、ard.b(long) setDayTime、dgj.Y() updateSkyBrightness
 */
public class CircuitDump extends MachineDump {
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
    for (Field f : but.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != but.class) continue;
      f.setAccessible(true);
      TYPES.put(f.get(null).toString().replace("entity.minecraft.", ""), f.get(null));
    }
    ard level = srv.J();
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
    for (String line : lines) {
      String[] p = line.split(" ");
      CompletableFuture<Void> done = new CompletableFuture<>();
      srv.execute(() -> {
        try {
          step(level, p, out);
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

  static final Map<String, Object> TYPES = new HashMap<>();

  static int sig(java.util.function.IntSupplier f) {
    try {
      return f.getAsInt();
    } catch (Throwable t) {
      return -1;
    }
  }

  static void step(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "sig" -> {
        // 每个状态单独摆着：导不导电、是不是信号源、往 6 个方向发的弱信号和强信号、比较器读到多少（-1 读不了）
        ji at = pos(p, 1);
        for (List<dwy> l : STATES.values())
          for (dwy s : l) {
            StringBuilder b = new StringBuilder("sig\t" + str(s) + "\t" + (s.d(level, at) ? 1 : 0) + (s.p() ? 1 : 0) + " ");
            int[] w = new int[12];
            boolean same = true;
            for (int i = 0; i < 6; i++) {
              jn d = jn.values()[i];
              w[i] = sig(() -> s.a((dfo) level, at, d));
              w[i + 6] = sig(() -> s.b(level, at, d));
              same &= w[i] == 0 && w[i + 6] == 0;
            }
            if (same) b.append("0 ");
            else {
              for (int i = 0; i < 6; i++) b.append(w[i]).append(i < 5 ? "," : "/");
              for (int i = 6; i < 12; i++) b.append(w[i]).append(i < 11 ? "," : " ");
            }
            // 铜灯看的是世界里那一格，不是传进去的状态：能读的都真的摆上去
            if (s.q()) level.a(at, s, 18);
            b.append(s.q() ? sig(() -> s.a((dgj) level, at)) : -1);
            if (s.q()) level.a(at, parse("air"), 18);
            out.println(b);
          }
      }
      case "hold" -> {
        // 每个状态：顶面中间托不托得住、顶面四边托不托得住，火把、红石线、中继器、压力板、铁轨、拉杆放在上面待不待得住，朝南的墙上火把靠在它南面待不待得住
        ji at = pos(p, 1), up = at.d(), side = new ji(at.u(), at.v(), at.w() + 1);
        dwy[] on = {parse("torch"), parse("redstone_wire"), parse("repeater"), parse("stone_pressure_plate"), parse("rail"), parse("lever[face=floor]")};
        dwy wall = parse("wall_torch[facing=south]");
        for (List<dwy> l : STATES.values())
          for (dwy s : l) {
            level.a(at, s, 18);
            StringBuilder b = new StringBuilder("hold\t" + str(s) + "\t");
            b.append(djn.a((dgm) level, at, jn.b) ? 1 : 0).append(djn.c((dfo) level, at) ? 1 : 0);
            for (dwy o : on) b.append(o.a((dgm) level, up) ? 1 : 0);
            b.append(wall.a((dgm) level, side) ? 1 : 0);
            out.println(b);
          }
        level.a(at, parse("air"), 18);
      }
      case "day" -> {
        // 阳光探测器：每 250 tick 的时间、正着反着各是多少
        ji at = pos(p, 1);
        for (String inv : new String[] {"false", "true"}) {
          StringBuilder b = new StringBuilder("day\t" + inv + "\t");
          for (int t = 0; t < 24000; t += 250) {
            level.a(at, parse("daylight_detector[inverted=" + inv + ",power=0]"), 2);
            level.b((long) t);
            level.Y();
            for (Method m : level.a_(at).b().getClass().getDeclaredMethods())
              if (Modifier.isStatic(m.getModifiers()) && Arrays.equals(m.getParameterTypes(), new Class<?>[] {dwy.class, dgj.class, ji.class})) {
                m.setAccessible(true);
                m.invoke(null, level.a_(at), level, at);
              }
            b.append(props(str(level.a_(at))).get("power")).append(',');
          }
          out.println(b);
        }
        level.a(at, parse("air"), 2);
      }
      case "target" -> {
        // 标靶：射中这一面的这个点，强度多少
        Method m = null;
        for (Method q : parse("target").b().getClass().getDeclaredMethods()) if (Arrays.equals(q.getParameterTypes(), new Class<?>[] {fax.class, fbb.class})) m = q;
        m.setAccessible(true);
        Random r = new Random(5);
        for (int i = 0; i < 300; i++) {
          jn d = jn.values()[r.nextInt(6)];
          double[] v = {r.nextDouble(), r.nextDouble(), r.nextDouble()};
          if (i % 3 == 0) for (int k = 0; k < 3; k++) v[k] = 0.4 + v[k] * 0.2;
          fbb at = new fbb(v[0], v[1], v[2]);
          out.println("target\t" + d.ordinal() + "," + v[0] + "," + v[1] + "," + v[2] + "\t" + m.invoke(null, new fax(at, d, new ji(0, 0, 0), false), at));
        }
      }
      case "push" -> {
        // 每个状态：活塞朝着推、推不推得碎，粘液块带着走，从侧面粘；后面是 PushReaction 的编号
        ji at = pos(p, 1);
        for (List<dwy> l : STATES.values())
          for (dwy s : l) out.println("push\t" + str(s) + "\t" + (dwr.a(s, level, at, jn.f, true, jn.f) ? 1 : 0) + (dwr.a(s, level, at, jn.f, false, jn.f) ? 1 : 0) + (dwr.a(s, level, at, jn.f, false, jn.c) ? 1 : 0) + s.r().ordinal());
      }
      case "circ" -> circ(level, p, out);
      default -> throw new RuntimeException(p[0]);
    }
  }

  /** circ 名字 ox oy oz 多少tick 盒子 动作;动作……   动作：tick/set/x,y,z/状态、use、fill/…/格/东西、put/…/实体、kill、hit/…/实体/面/x,y,z */
  static void circ(ard level, String[] p, PrintWriter out) throws Exception {
    ji o = pos(p, 2);
    int n = Integer.parseInt(p[5]);
    int[] box = Arrays.stream(p[6].split(",")).mapToInt(Integer::parseInt).toArray();
    List<String[]> acts = new ArrayList<>();
    for (String s : p[7].split(";")) acts.add(s.split("/"));
    evl data = (evl) get(ard.class, "L", level);
    Object ticks = get(ard.class, "T", level);
    Method tick = null, block = ard.class.getDeclaredMethod("d", ji.class, djn.class), events = ard.class.getDeclaredMethod("aw");
    for (Method m : ticks.getClass().getDeclaredMethods()) if (m.getName().equals("a") && Arrays.equals(m.getParameterTypes(), new Class<?>[] {long.class, int.class, java.util.function.BiConsumer.class})) tick = m;
    block.setAccessible(true);
    events.setAccessible(true);
    tick.setAccessible(true);
    Method blk = block;
    java.util.function.BiConsumer<ji, djn> run = (q, b) -> {
      try {
        blk.invoke(level, q, b);
      } catch (Exception e) {
        throw new RuntimeException(e);
      }
    };
    Map<ji, dwy> now = new LinkedHashMap<>();
    for (int y = box[1]; y <= box[4]; y++) for (int z = box[2]; z <= box[5]; z++) for (int x = box[0]; x <= box[3]; x++) {
      ji q = new ji(o.u() + x, o.v() + y, o.w() + z);
      now.put(q, level.a_(q));
    }
    Map<ji, dwy> before = new LinkedHashMap<>(now);
    List<bum> live = new ArrayList<>(), bodies = new ArrayList<>();
    Map<bum, String> where = new HashMap<>();
    StringBuilder b = new StringBuilder("circ\t" + p[1] + "\t");
    long t0 = level.ad();
    for (int t = 0; t <= n; t++) {
      if (t > 0) {
        data.a(level.ad() + 1);
        put(ard.class, "aa", level, true);
        tick.invoke(ticks, level.ad(), 65536, run);
        events.invoke(level);
        put(ard.class, "aa", level, false);
      }
      // 会被活塞推的：TNT 自己也动，牛站着不动
      if (t > 0) for (bum e : bodies) if (!e.aq().toString().contains("cow") && !e.dQ()) {
        e.K = e.dA();
        e.L = e.dC();
        e.M = e.dG();
        e.N = e.dL();
        e.h();
      }
      // 实体碰到方块（压力板、按钮）
      for (bum e : live) {
        ji q = e.dv();
        level.a_(q).a((dgj) level, q, e);
      }
      // 漏斗
      for (ji q : now.keySet()) if (level.c_(q) instanceof dvc h) dvc.a((dgj) level, q, level.a_(q), h);
      // 正在动的方块
      if (t > 0) for (ji q : now.keySet()) if (level.c_(q) instanceof dwu m) dwu.a((dgj) level, q, level.a_(q), m);
      for (String[] a : acts) {
        if (Integer.parseInt(a[0]) != t) continue;
        int[] c = Arrays.stream(a[2].split(",")).mapToInt(Integer::parseInt).toArray();
        ji q = new ji(o.u() + c[0], o.v() + c[1], o.w() + c[2]);
        switch (a[1]) {
          case "set" -> {
            // 和玩家放下去一样：形状跟着旁边、通知周围、再叫 setPlacedBy（比较器、中继器靠它知道一放下就有信号）
            // 侦测器除外：放下的时候不算“前面变了”，不然一放就响一下
            dwy s = a[3].startsWith("observer") ? parse(a[3]) : djn.b(parse(a[3]), (dgk) level, q);
            level.a(q, s, 3);
            if (level.a_(q) == s && !str(s).contains("door")) s.b().a((dgj) level, q, s, player(level), cwq.j);
          }
          case "raw" -> level.a(q, parse(a[3]), 18);
          case "use" -> level.a_(q).a((dgj) level, player(level), new fax(new fbb(q.u() + 0.5, q.v() + 0.5, q.w() + 0.5), jn.b, q, false));
          case "fill" -> {
            bse k = (bse) level.c_(q);
            k.a(Integer.parseInt(a[4 - 1]), item(a[4]));
            k.e();
          }
          case "put" -> {
            for (int k = 0; k < Integer.parseInt(a[4]); k++) {
              bum e = a[3].equals("item") ? new cld(level, 0, 0, 0, item("stone")) : make(TYPES.get(a[3]), level);
              e.a_(q.u() + 0.5, q.v(), q.w() + 0.5);
              level.b(e);
              live.add(e);
            }
          }
          case "ent" -> {
            bum e = make(TYPES.get(a[3]), level);
            double[] v = Arrays.stream(a[4].split(",")).mapToDouble(Double::parseDouble).toArray();
            e.a_(q.u() + v[0], q.v() + v[1], q.w() + v[2]);
            if (a.length > 5) {
              v = Arrays.stream(a[5].split(",")).mapToDouble(Double::parseDouble).toArray();
              e.i(new fbb(v[0], v[1], v[2]));
            }
            level.b(e);
            bodies.add(e);
          }
          // 矿车（v25）：第 a[3] 个骑到第 a[4] 个上；往第 a[3] 个里放东西；给熔炉矿车加燃料、推一把
          case "ride" -> bodies.get(Integer.parseInt(a[3])).a(bodies.get(Integer.parseInt(a[4])), true);
          case "load" -> ((bse) bodies.get(Integer.parseInt(a[3]))).a(Integer.parseInt(a[4]), item(a[5]));
          case "fuel" -> {
            cri e = (cri) bodies.get(Integer.parseInt(a[3]));
            put(cri.class, "i", e, Integer.parseInt(a[4]));
            double[] v = Arrays.stream(a[5].split(",")).mapToDouble(Double::parseDouble).toArray();
            e.b = new fbb(v[0], 0, v[1]);
          }
          case "kill" -> {
            for (bum e : live) e.at();
            live.clear();
          }
          case "hit" -> {
            bum e = make(TYPES.get(a[3]), level);
            double[] v = Arrays.stream(a[5].split(",")).mapToDouble(Double::parseDouble).toArray();
            fbb h = new fbb(q.u() + v[0], q.v() + v[1], q.w() + v[2]);
            level.a_(q).a((dgj) level, level.a_(q), new fax(h, jn.values()[Integer.parseInt(a[4])], q, false), (cpr) e);
          }
          default -> throw new RuntimeException(a[1]);
        }
      }
      StringBuilder d = new StringBuilder();
      for (Map.Entry<ji, dwy> e : now.entrySet()) {
        dwy s = level.a_(e.getKey());
        if (s == e.getValue()) continue;
        e.setValue(s);
        ji q = e.getKey();
        d.append(q.u() - o.u()).append(',').append(q.v() - o.v()).append(',').append(q.w() - o.w()).append('=').append(str(s)).append(' ');
      }
      for (int i = 0; i < bodies.size(); i++) {
        bum e = bodies.get(i);
        String w = (e.dA() - o.u()) + "," + (e.dC() - o.v()) + "," + (e.dG() - o.w());
        if (e.dQ()) w = "gone";
        else if (e instanceof cqx) {
          w += "," + e.dL();
          if (e instanceof bse c) {
            int k = 0;
            for (int j = 0; j < c.b(); j++) k += c.a(j).M();
            w += "," + k;
          }
        }
        if (!w.equals(where.put(e, w))) d.append('@').append(i).append('=').append(w).append(' ');
      }
      if (d.length() > 0) b.append(t).append('|').append(d.toString().trim()).append(';');
    }
    out.println(b);
    for (bum e : live) e.at();
    for (bum e : bodies) e.at();
    // 清掉，顺便把还约着的计划刻跑完
    for (int k = 0; k < 2; k++) for (Map.Entry<ji, dwy> e : before.entrySet()) if (level.a_(e.getKey()) != e.getValue()) level.a(e.getKey(), e.getValue(), 18);
    for (int k = 0; k < 200; k++) {
      data.a(level.ad() + 1);
      tick.invoke(ticks, level.ad(), 65536, run);
    }
    events.invoke(level);
    for (bum e : near(level, o, 24, 6)) e.at();
  }
}
