import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v26：酿造和药水。在原版服务端进程里直接调（tools/vanilla/make-brew-fixture.py 调用），别的 Dump 里写过的帮手直接用。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cyn Potion（a() 效果列表、b() 名字）、cyp PotionContents（b() 颜色）、kv.Q potion_contents、cyo PotionBrewing（a(cwq) isIngredient、d(cwq,cwq) mix）、dgj.L() potionBrewing
 *   btp MobEffect（d 属性加成、f() 好坏、g() 颜色、b() 混合用的 tick 数）、btr MobEffectInstance（d() 时长、e() 等级、m 藏着的那个）
 *   dud BrewingStandBlockEntity（m brewTime、s fuel、静态 a(dgj,ji,dwy,dud) tick）
 *   bvi LivingEntity（az() baseTick、bT 效果表、b(btr,bum) addEffect、e(jr) removeEffect、eD/eS/fw 生命、上限、金心、C(bum) getVisibilityPercent、h(jr) 属性值）
 *   cqd ThrownPotion（a(faz) onHit）、buf AreaEffectCloud（c() 半径）、cph Arrow（a(bvi) doPostHurtEffects）、bwq Attributes、coy.c(dwy) getDestroySpeed
 */
public class BrewDump extends CircuitDump {
  static final Map<String, jr<cyn>> POTIONS = new LinkedHashMap<>();
  static final Map<String, jr<btp>> EFFECTS = new LinkedHashMap<>();
  static final Map<String, jr<bwl>> ATTRS = new LinkedHashMap<>();
  static final Map<Object, String> NAMES = new HashMap<>();

  static String id(jr<?> h) {
    // Reference{ResourceKey[minecraft:potion / minecraft:swiftness]=…}
    String s = h.toString();
    return s.replaceAll("^.* / minecraft:([a-z_.]+)\\].*$", "$1");
  }

  @SuppressWarnings("unchecked")
  static <T> void collect(Class<?> c, Map<String, jr<T>> into) throws Exception {
    for (Field f : c.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != jr.class) continue;
      f.setAccessible(true);
      jr<T> h = (jr<T>) f.get(null);
      into.put(id(h), h);
      NAMES.put(h.a(), id(h));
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
    CompletableFuture<Void> ready = new CompletableFuture<>();
    srv.execute(() -> {
      try {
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
      } catch (Throwable t) {
        System.err.println("ERR init");
        t.printStackTrace();
      }
      ready.complete(null);
    });
    ready.get();
    for (String line : lines) {
      String[] p = line.split(" ");
      CompletableFuture<Void> done = new CompletableFuture<>();
      srv.execute(() -> {
        try {
          brew(level, p, out);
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

  /** 东西*几个；药水写成 potion:swiftness、splash_potion:…、lingering_potion:… */
  static cwq stack(String s) {
    if (s.equals("-")) return cwq.j;
    String[] n = s.split("\\*");
    String[] q = n[0].split(":");
    cwq st = q.length > 1 ? cyp.a(ITEMS.get(q[0]), POTIONS.get(q[1])) : new cwq(ITEMS.get(q[0]));
    st.e(n.length > 1 ? Integer.parseInt(n[1]) : 1);
    return st;
  }

  static String text(cwq st) {
    if (st.f()) return "-";
    String n = st.h().toString().replace("minecraft:", "");
    cyp c = (cyp) st.a(kv.Q, cyp.a);
    if (c.e().isPresent()) n += ":" + id(c.e().get());
    return n + (st.M() > 1 ? "*" + st.M() : "");
  }

  static String fx(btr e) throws Exception {
    btr hidden = (btr) get(btr.class, "m", e);
    return id(e.c()) + "," + e.e() + "," + e.d() + (hidden == null ? "" : "<" + fx(hidden));
  }

  @SuppressWarnings("unchecked")
  static String all(bvi e) throws Exception {
    Map<jr<btp>, btr> m = (Map<jr<btp>, btr>) get(bvi.class, "bT", e);
    TreeSet<String> s = new TreeSet<>();
    for (btr x : m.values()) s.add(fx(x));
    return String.join("&", s);
  }

  /** 这个玩家没有网络连接：效果加上以后才发包，发包那一下出错不管 */
  static void quiet(Runnable r) {
    try {
      r.run();
    } catch (NullPointerException e) {
    }
  }

  static bvi living(ard level, String type, double x, double y, double z) throws Exception {
    bvi e = (bvi) make(TYPES.get(type), level);
    e.a_(x, y, z);
    e.g(ATTRS.get("max_health")).a(20);
    e.x(20);
    level.b(e);
    return e;
  }

  static void brew(ard level, String[] p, PrintWriter out) throws Exception {
    cyo brewing = level.L();
    switch (p[0]) {
      case "static" -> {
        for (Map.Entry<String, jr<cyn>> e : POTIONS.entrySet()) {
          StringBuilder b = new StringBuilder("potion\t" + e.getKey() + "\t" + e.getValue().a().b() + "\t" + (cyp.a(ITEMS.get("potion"), e.getValue()).a(kv.Q, cyp.a).b() & 0xffffff) + "\t");
          for (btr x : e.getValue().a().a()) b.append(fx(x)).append(' ');
          out.println(b.toString().trim());
        }
        for (Map.Entry<String, jr<btp>> e : EFFECTS.entrySet()) {
          btp f = e.getValue().a();
          StringBuilder b = new StringBuilder("effect\t" + e.getKey() + "\t" + f.g() + "\t" + (f.a() ? 1 : 0) + "\t" + f.b() + "\t");
          f.a(0, (attr, mod) -> b.append(id(attr)).append(',').append(mod.c()).append(',').append(mod.d()).append(' '));
          out.println(b.toString().trim());
        }
        for (String c : new String[] {"potion", "splash_potion", "lingering_potion"})
          for (String k : POTIONS.keySet())
            for (String i : new TreeSet<>(ITEMS.keySet())) {
              cwq ing = new cwq(ITEMS.get(i)), bottle = stack(c + ":" + k);
              if (!brewing.a(ing) || !brewing.a(bottle, ing)) continue;
              out.println("mix\t" + c + ":" + k + "\t" + i + "\t" + text(brewing.d(ing, bottle)));
            }
        StringBuilder b = new StringBuilder("ingredient\t");
        for (String i : new TreeSet<>(ITEMS.keySet())) if (brewing.a(new cwq(ITEMS.get(i)))) b.append(i).append(' ');
        out.println(b.toString().trim());
        // 每种效果、每个等级，玩家身上的属性变成多少
        are who = player(level);
        for (String k : EFFECTS.keySet())
          for (int amp : new int[] {0, 1, 3}) {
            if (k.startsWith("instant") || k.equals("saturation")) continue;
            quiet(() -> who.b(new btr(EFFECTS.get(k), 1000, amp), null));
            StringBuilder r = new StringBuilder("attr\t" + k + "\t" + amp + "\t");
            for (Map.Entry<String, jr<bwl>> t : ATTRS.entrySet()) {
              bwm at = who.g(t.getValue());
              if (at != null && at.g() != at.b()) r.append(t.getKey()).append(',').append(at.b()).append(',').append(at.g()).append(' ');
            }
            r.append("dig,").append(who.c(parse("stone")));
            r.append(" jump,").append(who.fk());
            out.println(r);
            quiet(() -> who.e(EFFECTS.get(k)));
          }
      }
      // stand 名字 x y z 多少tick 动作;…   动作：第几tick/第几格/东西
      case "stand" -> {
        ji at = pos(p, 2);
        level.a(at, parse("brewing_stand"), 18);
        dud be = (dud) level.c_(at);
        int n = Integer.parseInt(p[5]);
        StringBuilder b = new StringBuilder("stand\t" + p[1] + "\t");
        String last = "";
        for (int t = 0; t <= n; t++) {
          for (String s : p[6].split(";")) {
            String[] a = s.split("/");
            if (Integer.parseInt(a[0]) == t) be.a(Integer.parseInt(a[1]), stack(a[2]));
          }
          dud.a((dgj) level, at, level.a_(at), be);
          StringBuilder r = new StringBuilder();
          int time = (int) get(dud.class, "m", be);
          r.append(get(dud.class, "s", be)).append('|');
          for (int i = 0; i < 5; i++) r.append(text(be.a(i))).append(i < 4 ? "," : "|");
          for (dxp q : djs.b) r.append((Boolean) level.a_(at).c(q) ? 1 : 0);
          // 进度每 tick 减 1，只在别的变了、或者进度跳了的时候记
          String key = r + (time > 0 ? "+" : "");
          if (!key.equals(last)) b.append(t).append('|').append(time).append('|').append(r).append(';');
          last = key;
        }
        out.println(b);
        level.a(at, parse("air"), 18);
      }
      case "hop" -> {
        // 每种东西能不能从每一面放进每一格、拿出每一格
        ji at = pos(p, 1);
        level.a(at, parse("brewing_stand"), 18);
        dud be = (dud) level.c_(at);
        for (jn d : jn.values()) {
          StringBuilder b = new StringBuilder("slots\t" + d.ordinal() + "\t");
          for (int i : be.a(d)) b.append(i).append(',');
          out.println(b);
        }
        for (String i : new TreeSet<>(ITEMS.keySet())) {
          StringBuilder b = new StringBuilder();
          for (int k = 0; k < 5; k++) b.append(be.a(k, new cwq(ITEMS.get(i)), jn.b) ? 1 : 0);
          b.append(' ');
          for (int k = 0; k < 5; k++) b.append(be.b(k, new cwq(ITEMS.get(i)), jn.a) ? 1 : 0);
          if (!b.toString().equals("00000 11101")) out.println("hop\t" + i + "\t" + b);
        }
        level.a(at, parse("air"), 18);
      }
      // fx 名字 生物 x y z 多少tick 动作;…   动作：tick/add/效果,等级,时长、tick/rm/效果、tick/hurt/n、tick/hp/n；只跑 baseTick，不动
      case "fx" -> {
        bvi e = living(level, p[2], Double.parseDouble(p[3]), Double.parseDouble(p[4]), Double.parseDouble(p[5]));
        int n = Integer.parseInt(p[6]);
        StringBuilder b = new StringBuilder("fx\t" + p[1] + "\t");
        String last = "";
        for (int t = 0; t <= n; t++) {
          if (t > 0) {
            put(bum.class, "af", e, (int) get(bum.class, "af", e) + 1);
            e.az();
          }
          boolean act = false;
          StringBuilder ok = new StringBuilder();
          for (String s : p[7].split(";")) {
            String[] a = s.split("/");
            if (Integer.parseInt(a[0]) != t) continue;
            act = true;
            switch (a[1]) {
              case "add" -> {
                String[] v = a[2].split(",");
                ok.append(e.b(new btr(EFFECTS.get(v[0]), Integer.parseInt(v[2]), Integer.parseInt(v[1])), null) ? 1 : 0);
              }
              case "rm" -> ok.append(e.e(EFFECTS.get(a[2])) ? 1 : 0);
              case "hurt" -> ok.append(e.a(level, level.ak().p(), Float.parseFloat(a[2])) ? 1 : 0);
              case "hp" -> e.x(Float.parseFloat(a[2]));
            }
          }
          String s = e.eD() + "," + e.fw() + "," + e.eS();
          String now = s + "|" + all(e).replaceAll(",\\d+(?=$|&|<)", "");
          if (act || !now.equals(last)) b.append(t).append('|').append(ok).append('|').append(s).append('|').append(all(e)).append(';');
          last = now;
        }
        out.println(b);
        e.at();
      }
      // move 名字 x y z vx,vy,vz 多少tick 效果&效果   猪自己不走（速度设成 0），每 tick 的高度、速度、摔落距离、生命
      case "move" -> {
        bvi e = living(level, "pig", Double.parseDouble(p[2]), Double.parseDouble(p[3]), Double.parseDouble(p[4]));
        e.g(ATTRS.get("movement_speed")).a(0);
        double[] v = Arrays.stream(p[5].split(",")).mapToDouble(Double::parseDouble).toArray();
        e.i(new fbb(v[0], v[1], v[2]));
        for (String s : p[7].split("&")) {
          if (s.equals("-")) continue;
          String[] f = s.split(",");
          e.b(new btr(EFFECTS.get(f[0]), Integer.parseInt(f[2]), Integer.parseInt(f[1])), null);
        }
        StringBuilder b = new StringBuilder("move\t" + p[1] + "\t");
        for (int t = 0; t < Integer.parseInt(p[6]); t++) {
          put(bum.class, "af", e, (int) get(bum.class, "af", e) + 1);
          e.h();
          b.append(e.dA()).append(',').append(e.dC()).append(',').append(e.dG()).append(',').append(e.dy().e).append(',').append(e.eD()).append(';');
        }
        out.println(b);
        e.at();
      }
      // splash 名字 药水 x y z 砸中第几个(-1 没有) 生物,dx,dy,dz&…
      case "splash" -> {
        double x = Double.parseDouble(p[3]), y = Double.parseDouble(p[4]), z = Double.parseDouble(p[5]);
        List<bvi> es = new ArrayList<>();
        for (String s : p[7].split("&")) {
          String[] f = s.split(",");
          es.add(living(level, f[0], x + Double.parseDouble(f[1]), y + Double.parseDouble(f[2]), z + Double.parseDouble(f[3])));
          bvi e = es.get(es.size() - 1);
          e.x(10);
          if (f.length > 4) e.h(Integer.parseInt(f[4]));
        }
        cqd q = new cqd(level, x, y, z, stack(p[2]));
        int hit = Integer.parseInt(p[6]);
        faz h = hit < 0 ? new fax(new fbb(x, y, z), jn.b, new ji((int) Math.floor(x), (int) Math.floor(y) - 1, (int) Math.floor(z)), false) : new fay(es.get(hit));
        Method m = cqd.class.getDeclaredMethod("a", faz.class);
        m.setAccessible(true);
        m.invoke(q, h);
        StringBuilder b = new StringBuilder("splash\t" + p[1] + "\t");
        for (bvi e : es) b.append(e.eD()).append('|').append(all(e)).append('|').append(e.bY() ? 1 : 0).append(';');
        out.println(b);
        for (bvi e : es) e.at();
        for (Object o : level.a(buf.class, new faw(x - 5, y - 5, z - 5, x + 5, y + 5, z + 5))) ((bum) o).at();
      }
      // cloud 名字 药水 x y z 多少tick 生物,dx,dy,dz,从第几tick来&…
      case "cloud" -> {
        double x = Double.parseDouble(p[3]), y = Double.parseDouble(p[4]), z = Double.parseDouble(p[5]);
        cqd q = new cqd(level, x, y, z, stack(p[2]));
        Method m = cqd.class.getDeclaredMethod("a", faz.class);
        m.setAccessible(true);
        m.invoke(q, new fax(new fbb(x, y, z), jn.b, new ji((int) Math.floor(x), (int) Math.floor(y) - 1, (int) Math.floor(z)), false));
        buf c = (buf) level.a(buf.class, new faw(x - 5, y - 5, z - 5, x + 5, y + 5, z + 5)).get(0);
        String[] who = p[7].split("&");
        bvi[] es = new bvi[who.length];
        String[] last = new String[who.length];
        StringBuilder b = new StringBuilder("cloud\t" + p[1] + "\t");
        for (int t = 1; t <= Integer.parseInt(p[6]); t++) {
          for (int i = 0; i < who.length; i++) {
            String[] f = who[i].split(",");
            if (Integer.parseInt(f[4]) != t) continue;
            es[i] = living(level, f[0], x + Double.parseDouble(f[1]), y + Double.parseDouble(f[2]), z + Double.parseDouble(f[3]));
            es[i].x(10);
          }
          put(bum.class, "af", c, (int) get(bum.class, "af", c) + 1);
          c.h();
          b.append(t).append('|').append(c.dQ() ? "gone" : c.c());
          for (int i = 0; i < es.length; i++) {
            if (es[i] == null) continue;
            String s = es[i].eD() + "/" + all(es[i]);
            if (!s.equals(last[i])) b.append('|').append(i).append('=').append(s);
            last[i] = s;
          }
          b.append(';');
          if (c.dQ()) break;
        }
        out.println(b);
        for (bvi e : es) if (e != null) e.at();
        c.at();
      }
      // throw 名字 x y z vx,vy,vz 多少tick
      case "throw" -> {
        cqd e = new cqd(level, Double.parseDouble(p[2]), Double.parseDouble(p[3]), Double.parseDouble(p[4]), stack("splash_potion:water"));
        double[] v = Arrays.stream(p[5].split(",")).mapToDouble(Double::parseDouble).toArray();
        e.i(new fbb(v[0], v[1], v[2]));
        StringBuilder b = new StringBuilder("throw\t" + p[1] + "\t");
        for (int t = 0; t < Integer.parseInt(p[6]); t++) {
          put(bum.class, "af", e, (int) get(bum.class, "af", e) + 1);
          e.h();
          b.append(e.dA()).append(',').append(e.dC()).append(',').append(e.dG()).append(';');
        }
        out.println(b);
      }
      // tip 药水 生物 x y z：药箭射中以后有什么效果
      case "tip" -> {
        for (String k : POTIONS.keySet()) {
          bvi e = living(level, p[1], Double.parseDouble(p[2]), Double.parseDouble(p[3]), Double.parseDouble(p[4]));
          e.x(10);
          cph a = new cph(level, 0, 0, 0, stack("tipped_arrow:" + k), null);
          Method m = cph.class.getDeclaredMethod("a", bvi.class);
          m.setAccessible(true);
          m.invoke(a, e);
          out.println("tip\t" + p[1] + "\t" + k + "\t" + e.eD() + "|" + all(e));
          e.at();
        }
      }
      // seen：隐身的玩家穿几件盔甲，被发现的距离打几折
      case "seen" -> {
        are who = player(level);
        String[] worn = {"iron_boots", "iron_leggings", "iron_chestplate", "iron_helmet"};
        buu[] slots = {buu.c, buu.d, buu.e, buu.f};
        for (int n = 0; n <= 4; n++) {
          if (n > 0) who.a(slots[n - 1], new cwq(ITEMS.get(worn[n - 1])));
          double plain = who.C(null);
          quiet(() -> who.b(new btr(EFFECTS.get("invisibility"), 100, 0), null));
          who.k(true);
          out.println("seen\t" + n + "\t" + plain + "\t" + who.C(null));
          who.k(false);
          quiet(() -> who.e(EFFECTS.get("invisibility")));
        }
      }
      default -> throw new RuntimeException(p[0]);
    }
  }
}
