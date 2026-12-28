import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v35：末影龙、末影水晶、龙的一整场战斗、折跃门。在原版服务端进程里直接调（tools/vanilla/make-dragon-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cjw EnderDragon（ct 阶段管理 ckn，cw 24 个路口，cr 这场战斗，b 飞过的地方 cju，ca 转弯的劲，bX 扇翅膀，bY 卡在墙里，bZ 死了多久，cv 坐着挨了多少）
 *   cjt 身体的一块、ckm 阶段、ckg 一个阶段、cjv EndCrystal、eaw EndDragonFight（q 还有几个水晶，n 折跃门的顺序，z 复活到哪一步，A 这一步多久了，B 四个水晶，y 门在哪）
 *   eav 复活的五步、ehj 黑曜石柱、dvt TheEndGatewayBlockEntity、cpi DragonFireball、buf AreaEffectCloud、cfr Sensing、etm 路口、eto 一条路
 */
public class DragonDump extends EndDump {
  static final ji POD = new ji(0, 62, 0);

  /** 摆好场地：正中间一座没开的门（底在 y = 62），另外几根柱子（x,z,顶） */
  static void arena(ard level, String tops) throws Exception {
    for (int cx = -5; cx <= 5; cx++) for (int cz = -5; cz <= 5; cz++) level.a(cx, cz);
    new efy(false).a(eik.b, level, gen, azh.a(1L), POD);
    if (!tops.equals("-")) for (String t : tops.split(";")) {
      String[] q = t.split(",");
      level.a(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[2]), Integer.parseInt(q[1])), djp.b.m(), 2 | 16);
    }
  }
  static void clean(ard level, String tops) {
    ajo(level, POD.b(-5, -3, -5), POD.b(5, 6, 5));
    if (!tops.equals("-")) for (String t : tops.split(";")) {
      String[] q = t.split(",");
      level.a(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[2]), Integer.parseInt(q[1])), djp.a.m(), 2 | 16);
    }
    for (String t : new String[] {"dragon_fireball", "area_effect_cloud", "end_crystal", "experience_orb", "item", "ender_dragon"}) for (bum e : all(level, t)) e.at();
  }
  static eaw fight(ard level, long seed, int crystals) throws Exception {
    eaw f = new eaw(level, seed, (eaw.a) get(Class.forName("eaw$a"), "b", null), ji.c);
    put(eaw.class, "q", f, crystals);
    return f;
  }
  static cjw dragon(ard level, String at, long seed, eaw f) throws Exception {
    String[] p = at.split(",");
    cjw e = new cjw(but.P, level);
    e.a_(d(p[0]), d(p[1]), d(p[2]));
    e.v(Float.parseFloat(p[3]));
    // 头朝哪：造出来时是 0 到 6.28° 里随便一个，以后再也不动（它不跑平常生物转头的那一段）
    e.q(2.5f);
    put(bum.class, "ae", e, azh.a(seed));
    e.a(f);
    return e;
  }
  /** 无敌时间还剩多少 */
  static final String STILL = "aj";
  static int still(bum e) throws Exception { return (Integer) get(bum.class, STILL, e); }
  static ckm<?> phase(String n) { return ckm.a(Integer.parseInt(n)); }
  static String f9(double v) { return String.valueOf(Math.round(v * 1e9) / 1e9); }
  static String way(eto w) {
    if (w == null) return "-";
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < w.e(); i++) { etm n = w.a(i); b.append(n.a + "," + n.b + "," + n.c + ";"); }
    return b.toString();
  }

  static void drake(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "fly" -> {
        // fly 名字 种子 x,y,z,yaw 阶段 水晶 多少tick 柱子 玩家（tick:x,y,z;…，- 是没有）
        arena(level, p[7]);
        eaw f = fight(level, Long.parseLong(p[2]), Integer.parseInt(p[5]));
        cjw e = dragon(level, p[3], Long.parseLong(p[2]), f);
        are pl = p[8].equals("-") ? null : stand(level, p[8].split(";")[0].split(":")[1], true);
        if (pl == null) ((List<?>) get(ard.class, "I", level)).clear();
        if (pl != null) mute(pl);
        Map<Integer, String> moves = new HashMap<>();
        if (pl != null) for (String m : p[8].split(";")) moves.put(Integer.parseInt(m.split(":")[0]), m.split(":")[1]);
        e.go().a(phase(p[4]));
        StringBuilder b = new StringBuilder(), made = new StringBuilder();
        Set<Integer> seen = new HashSet<>();
        String at = pl == null ? null : p[8].split(";")[0].split(":")[1];
        for (int i = 0; i < Integer.parseInt(p[6]); i++) {
          if (moves.containsKey(i)) at = moves.get(i);
          if (pl != null) {
            String[] q = at.split(",");
            pl.a_(d(q[0]), d(q[1]), d(q[2]));
            pl.x(20f);
          }
          e.bz();
          e.af++;
          e.d_();
          b.append(f9(e.dA()) + "," + f9(e.dC()) + "," + f9(e.dG()) + "," + f9(e.dL()) + "," + e.go().a().h().b() + "," + f9(e.bX) + "," + f9(e.ca) + "," + f9(e.c.dA()) + "," + f9(e.c.dC()) + "," + f9(e.c.dG()) + ";");
          for (String t : new String[] {"dragon_fireball", "area_effect_cloud"}) for (bum o : all(level, t)) if (seen.add(o.ar()))
            made.append(i + "," + t + "," + f9(o.dA()) + "," + f9(o.dC()) + "," + f9(o.dG()) + "," + f9(o.dy().d) + "," + f9(o.dy().e) + "," + f9(o.dy().f) + ";");
        }
        out.println("fly\t" + p[1] + "\t" + b + "\t" + made + "\t" + f9(e.eD()));
        clean(level, p[7]);
      }
      case "path" -> {
        // path 名字 水晶 从 到 多出来的一点（x,y,z 或 -） 柱子
        arena(level, p[6]);
        cjw e = dragon(level, "0,90,0,0", 1, fight(level, 1, Integer.parseInt(p[2])));
        e.t();
        String[] q = p[5].split(",");
        etm extra = p[5].equals("-") ? null : new etm(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2]));
        out.println("path\t" + p[1] + "\t" + way(e.a(Integer.parseInt(p[3]), Integer.parseInt(p[4]), extra)));
        clean(level, p[6]);
      }
      case "nodes" -> {
        // nodes 名字 柱子：24 个路口在哪；再问几个位置离哪个最近（水晶 0 个、10 个）
        arena(level, p[2]);
        StringBuilder b = new StringBuilder();
        for (int c : new int[] {0, 10}) {
          cjw e = dragon(level, "0,90,0,0", 1, fight(level, 1, c));
          e.t();
          if (c == 0) for (etm n : (etm[]) get(cjw.class, "cw", e)) b.append(n.a + "," + n.b + "," + n.c + ";");
          b.append("\t");
          for (int i = 0; i < 40; i++) b.append(e.q((i * 37) % 141 - 70, 60 + (i * 13) % 60, (i * 53) % 141 - 70) + ",");
        }
        out.println("nodes\t" + p[1] + "\t" + b);
        clean(level, p[2]);
      }
      case "hurt" -> {
        // hurt 名字 阶段 几下：第几块/种类/多少/隔几 tick;…
        cjw e = dragon(level, "0,90,0,0", 1, null);
        e.go().a(phase(p[2]));
        are pl = stand(level, "0,80,0", true);
        mute(pl);
        StringBuilder b = new StringBuilder();
        for (String s : p[3].split(";")) {
          String[] q = s.split("/");
          bum by = q[1].equals("zombie") ? make(TYPES.get("zombie"), level) : pl;
          btc src = switch (q[1]) {
            case "player" -> level.ak().a(pl);
            case "zombie" -> level.ak().b((bvi) by);
            case "explosion" -> level.ak().d(null, null);
            case "arrow" -> level.ak().a((cpf) make(TYPES.get("arrow"), level), (bum) pl);
            default -> level.ak().p();
          };
          boolean ok = e.x()[Integer.parseInt(q[0])].a(level, src, Float.parseFloat(q[2]));
          b.append(ok + "," + f9(e.eD()) + "," + e.go().a().h().b() + ";");
          for (int i = 0; i < Integer.parseInt(q[3]); i++) if (still(e) > 0) put(bum.class, STILL, e, still(e) - 1);
        }
        out.println("hurt\t" + p[1] + "\t" + b);
        clean(level, "-");
      }
      case "walls" -> {
        // walls 名字 种子 方块（x,y,z,名字;…，相对 100,80,100）：头撞上去，哪些碎了、有没有卡住
        ji o = new ji(100, 80, 100);
        level.a(6, 6);
        for (String s : p[3].split(";")) { String[] q = s.split(",", 4); level.a(o.b(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])), parse(q[3]), 2 | 16); }
        cjw e = dragon(level, "100,90,100,0", Long.parseLong(p[2]), null);
        boolean stuck = (Boolean) method(cjw.class, "a", ard.class, faw.class).invoke(e, level, new faw(100.2, 80.1, 100.3, 102.9, 82.6, 102.2));
        StringBuilder b = new StringBuilder();
        for (String s : p[3].split(";")) { String[] q = s.split(",", 4); ji at = o.b(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])); b.append(level.a_(at).l() ? "0" : "1"); level.a(at, djp.a.m(), 2 | 16); }
        out.println("walls\t" + p[1] + "\t" + stuck + "\t" + b);
        clean(level, "-");
      }
      case "wing" -> {
        // wing 名字 yaw 阶段 猪在哪（相对龙）：翅膀扇一下，猪飞多快、掉多少血；头碰一下掉多少
        cjw e = dragon(level, "0,90,0," + p[2], 1, null);
        e.go().a(phase(p[3]));
        ((cjt) get(cjw.class, "cl", e)).a_(0.3, 90, -0.2);
        String[] q = p[4].split(",");
        bvi pig = (bvi) make(TYPES.get("iron_golem"), level);
        pig.a_(d(q[0]), 90 + d(q[1]), d(q[2]));
        method(cjw.class, "a", ard.class, List.class).invoke(e, level, List.of(pig));
        String b = f9(pig.dy().d) + "," + f9(pig.dy().e) + "," + f9(pig.dy().f) + "," + f9(pig.eD());
        bvi two = (bvi) make(TYPES.get("iron_golem"), level);
        method(cjw.class, "b", ard.class, List.class).invoke(e, level, List.of(two));
        out.println("wing\t" + p[1] + "\t" + b + "\t" + f9(two.eD()));
      }
      case "order" -> {
        // order 名字 种子：折跃门按什么顺序出现
        out.println("order\t" + p[1] + "\t" + get(eaw.class, "n", fight(level, Long.parseLong(p[2]), 0)));
      }
      case "respawn" -> {
        // respawn 名字：四个水晶摆好以后，每一步在第几 tick、水晶的光打到哪、柱子上的水晶什么时候回来
        ard end = srv.a(dgj.k);
        for (int cx = -5; cx <= 5; cx++) for (int cz = -5; cz <= 5; cz++) end.a(cx, cz);
        eaw f = fight(end, end.E(), 0);
        ji door = new ji(0, 70, 0);
        new efy(true).a(eik.b, end, gen, azh.a(1L), door);
        put(eaw.class, "t", f, true);
        put(eaw.class, "x", f, false);
        put(eaw.class, "y", f, door);
        f.a();
        for (ehj.a s : ehj.a(end)) for (Object c : end.a(cjv.class, s.f())) ((bum) c).at();
        are pl = player(end);
        mute(pl);
        pl.a_(30, 120, 30);
        List<are> list = (List<are>) get(ard.class, "I", end);
        list.clear();
        list.add(pl);
        List<cjv> four = new ArrayList<>();
        for (int[] c : new int[][] {{0, -3}, {3, 0}, {0, 3}, {-3, 0}}) {
          cjv k = new cjv(end, c[0] + 0.5, 71, c[1] + 0.5);
          k.a(false);
          end.b(k);
          four.add(k);
        }
        f.g();
        StringBuilder b = new StringBuilder();
        String last = "";
        int t = 0;
        for (; t < 1200; t++) {
          int up = 0;
          StringBuilder beams = new StringBuilder();
          for (ehj.a s : ehj.a(end)) for (Object c : end.a(cjv.class, s.f())) { up++; cjv k = (cjv) c; beams.append(k.l() == null ? "-" : "+"); }
          Object z = get(eaw.class, "z", f);
          int alive = 0;
          for (cjv k : four) if (!k.dQ()) alive++;
          String now = (z == null ? "-" : ((Enum<?>) z).ordinal()) + "," + alive + "," + (four.get(0).l() == null ? "-" : xyz(four.get(0).l())) + "," + up + "," + beams + "," + get(eaw.class, "t", f) + "," + (f.i() != null) + "," + str(end.a_(door.b(1, 0, 0))).replace("minecraft:", "").replaceAll("\\[.*", "");
          if (!now.equals(last)) b.append(t + ":" + now + ";");
          last = now;
          if (t > 0 && z == null) break;
          f.c();
        }
        out.println("respawn\t" + p[1] + "\t" + end.E() + "\t" + b);
        list.clear();
        for (String q : new String[] {"end_crystal", "ender_dragon"}) for (bum e : all(end, q)) e.at();
      }
      case "gate" -> {
        // gate 名字 x y z：从主岛的一座折跃门走过去，那边的门在哪、人站在哪
        ard end = srv.a(dgj.k);
        ji from = new ji(Integer.parseInt(p[2]), Integer.parseInt(p[3]), Integer.parseInt(p[4]));
        ji to = (ji) method(dvt.class, "b", ard.class, ji.class).invoke(null, end, from);
        ji door = to.b(10);
        method(dvt.class, "a", ard.class, ji.class, eic.class).invoke(null, end, door, eic.a(from, false));
        ji stand = (ji) method(dvt.class, "a", dgj.class, ji.class).invoke(null, end, door);
        out.println("gate\t" + p[1] + "\t" + end.E() + "\t" + xyz(door) + "\t" + xyz(stand));
      }
      default -> end(level, p, out);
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
          else drake(level, p, out);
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
