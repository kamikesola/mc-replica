import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v21：点着的 TNT、桶、钓鱼。在原版服务端进程里直接调（tools/vanilla/make-fishing-fixture.py 调用）。
 * 摆方块、拿服务端对象这些和 WeatherDump 一样，直接用它的。
 *
 * 用到的混淆名（1.21.4，WeatherDump 里写过的不重复）：
 *   cle PrimedTnt、cvc BucketItem、djv BucketPickup、cpn FishingHook、cwu Items、evv LootParams、evx LootTable、eym / eyl LootContextParams / ParamSets
 *   cpn.b syncronizedRandom、c biting、d outOfWaterTime、i nibble、j timeUntilLured、k timeUntilHooked、m openWater、n hookedIn、o currentState、b(ji) calculateOpenWater
 *   bum.ae random、bum.dy() getDeltaMovement、bum.i(fbb) setDeltaMovement、bum.aJ() onGround、dgj.ad() getGameTime
 */
public class FishDump extends WeatherDump {
  static are player;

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
      if (f.get(null).toString().equals("entity.minecraft.cow")) cow = f.get(null);
    }
    ard level = srv.J();
    for (Object o : (Iterable<?>) djn.q) {
      dwy s = (dwy) o;
      String t = str(s);
      int i = t.indexOf('[');
      STATES.computeIfAbsent(i < 0 ? t : t.substring(0, i), k -> new ArrayList<>()).add(s);
    }
    for (String line : lines) {
      String[] p = line.split(" ");
      if (p[0].equals("wait")) {
        Thread.sleep(Long.parseLong(p[1]));
        continue;
      }
      CompletableFuture<Void> done = new CompletableFuture<>();
      srv.execute(() -> {
        try {
          if (p[0].equals("set") || p[0].equals("rain")) WeatherDump.run(level, p, out);
          else go(level, p, out);
        } catch (Throwable t) {
          System.err.println("ERR " + line);
          t.printStackTrace();
        }
        done.complete(null);
      });
      done.get();
    }
    out.close();
    System.out.println("FISH DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }

  static are player(ard level) throws Exception {
    if (player == null) {
      Object profile = Class.forName("com.mojang.authlib.GameProfile").getConstructor(UUID.class, String.class).newInstance(new UUID(1, 2), "probe");
      for (Constructor<?> c : are.class.getDeclaredConstructors()) player = (are) c.newInstance(srv, level, profile, aqo.a());
      player.a(bsk.a, new cwq(cwu.rS));
    }
    return player;
  }

  static String v(fbb p) {
    return p.d + "," + p.e + "," + p.f;
  }

  static String at(bum e) {
    return e.dA() + "," + e.dC() + "," + e.dG();
  }

  static cpn hook(ard level, int luck, int lure, long seed) throws Exception {
    cpn h = new cpn(player(level), level, luck, lure);
    put(bum.class, "ae", h, azh.a(seed));
    return h;
  }

  static void go(ard level, String[] p, PrintWriter out) throws Exception {
    switch (p[0]) {
      case "tnt" -> {
        // tnt 名字 x y z vx vy vz：点着，记 79 tick 的位置
        cle t = new cle(level, Double.parseDouble(p[2]), Double.parseDouble(p[3]), Double.parseDouble(p[4]), null);
        t.i(new fbb(Double.parseDouble(p[5]), Double.parseDouble(p[6]), Double.parseDouble(p[7])));
        StringBuilder b = new StringBuilder("tnt\t" + p[1] + "\t" + String.join(",", Arrays.copyOfRange(p, 2, 8)) + "\t");
        for (int i = 0; i < 79; i++) {
          t.h();
          b.append(at(t)).append(';');
        }
        out.println(b);
      }
      case "item" -> {
        // item 名字 x y z vx vy vz：掉在地上的东西，记 120 tick 的位置
        cld t = new cld(level, Double.parseDouble(p[2]), Double.parseDouble(p[3]), Double.parseDouble(p[4]), new cwq(cwu.rS), Double.parseDouble(p[5]), Double.parseDouble(p[6]), Double.parseDouble(p[7]));
        put(bum.class, "ae", t, azh.a(1L));
        StringBuilder b = new StringBuilder("item\t" + p[1] + "\t" + String.join(",", Arrays.copyOfRange(p, 2, 8)) + "\t");
        // 掉进岩浆烧没了就停
        for (int i = 0; i < 120 && !t.dQ(); i++) {
          // 停在地上以后每 4 tick 才动一次，看的是 (tickCount + 编号) % 4
          t.af = i - t.ar();
          t.h();
          b.append(at(t)).append(';');
        }
        out.println(b);
      }
      case "buckets" -> {
        // buckets x y z：每个状态放在这一格，倒水 / 倒岩浆以后变成什么，拿空桶舀得到什么
        ji at = pos(p, 1);
        cvc water = null, lava = null;
        for (Field f : cwu.class.getDeclaredFields()) {
          if (!Modifier.isStatic(f.getModifiers()) || f.getType() != cwm.class) continue;
          f.setAccessible(true);
          Object it = f.get(null);
          if (it.toString().equals("minecraft:water_bucket")) water = (cvc) it;
          if (it.toString().equals("minecraft:lava_bucket")) lava = (cvc) it;
        }
        for (List<dwy> l : STATES.values()) {
          // 直接写明“算实心 / 不算实心”的方块（dwx$d.u forceSolidOn、t forceSolidOff），不看碰撞箱
          Object q = get(dwx.class, "aQ", l.get(0).b());
          Class<?> props = Class.forName("dwx$d");
          boolean on = (boolean) get(props, "u", q), off = (boolean) get(props, "t", q);
          if (on || off) out.println("solid\t" + (on ? "on" : "off") + "\t" + str(l.get(0)).replaceAll("\\[.*", ""));
          for (dwy s : l) {
            StringBuilder r = new StringBuilder();
            for (cvc b : new cvc[] {water, lava}) {
              level.a(at, s, 18);
              if (level.a_(at) != s) level.a(at, s, 2 | 16 | 1024);
              boolean ok = b.a((coy) null, (dgj) level, at, (fax) null);
              dwy now = level.a_(at);
              r.append(ok).append(now == s ? "" : "=" + str(now)).append('\t');
            }
            level.a(at, s, 18);
            if (s.b() instanceof djv k) {
              cwq st = k.a(player(level), level, at, s);
              dwy now = level.a_(at);
              r.append(st.f() ? "-" : st.h().toString().replace("minecraft:", "") + "=" + str(now));
            } else r.append('-');
            level.a(at, djp.a.m(), 18);
            out.println("bucket\t" + str(s) + "\t" + r);
          }
        }
      }
      case "open" -> {
        cpn h = hook(level, 0, 0, 1);
        out.println("open\t" + p[1] + "\t" + call(cpn.class, "b", h, new Class<?>[] {ji.class}, pos(p, 2)));
        h.at();
      }
      case "hook" -> {
        // hook 名字 luck lure 种子 玩家x y z yaw pitch ticks：扔出去，一 tick 一 tick 记
        are pl = player(level);
        double x = Double.parseDouble(p[5]), y = Double.parseDouble(p[6]), z = Double.parseDouble(p[7]);
        pl.a_(x, y, z);
        pl.v(Float.parseFloat(p[8]));
        pl.w(Float.parseFloat(p[9]));
        cpn h = new cpn(pl, level, Integer.parseInt(p[2]), Integer.parseInt(p[3]));
        azh r = azh.a(Long.parseLong(p[4]));
        put(bum.class, "ae", h, r);
        // 构造的时候用的是它自己的随机数，散布没法对，速度重新设成没有散布的
        double dx = Double.parseDouble(p[11]), dy = Double.parseDouble(p[12]), dz = Double.parseDouble(p[13]);
        h.i(new fbb(dx, dy, dz));
        h.a_(UUID.nameUUIDFromBytes(p[1].getBytes()));
        long sync = h.cG().getLeastSignificantBits() ^ level.ad();
        StringBuilder b = new StringBuilder("hook\t" + p[1] + "\t" + String.join(",", Arrays.copyOfRange(p, 2, 14)) + "\t" + sync + "\t" + at(h) + "\t");
        int n = Integer.parseInt(p[10]);
        String last = "";
        for (int i = 1; i <= n && !h.dQ(); i++) {
          h.h();
          String s = get(cpn.class, "o", h) + "," + ((int) get(cpn.class, "i", h) > 0) + "," + ((int) get(cpn.class, "k", h) > 0) + "," + ((int) get(cpn.class, "j", h) > 0) + "," + get(cpn.class, "m", h) + "," + h.aJ();
          if (i <= 60 || i % 25 == 0 || !s.equals(last))
            b.append(i).append('|').append(at(h)).append('|').append(v(h.dy())).append('|').append(s).append(',').append(get(cpn.class, "i", h)).append(',').append(get(cpn.class, "k", h)).append(',').append(get(cpn.class, "j", h)).append(',').append(get(cpn.class, "d", h)).append(';');
          last = s;
        }
        out.println(b + "\t" + h.dQ() + "\t" + r.f());
        h.at();
      }
      case "loot" -> {
        // loot 运气 开阔水面 从 到：每个种子钓上来什么
        cpn h = hook(level, 0, 0, 1);
        put(cpn.class, "m", h, p[2].equals("true"));
        evx t = srv.bc().b(evo.am);
        for (long seed = Long.parseLong(p[3]); seed < Long.parseLong(p[4]); seed++) {
          evv q = new evv.a(level).a(eym.f, new fbb(0, -60, 0)).a(eym.i, new cwq(cwu.rS)).a(eym.a, h).a(Float.parseFloat(p[1])).a(eyl.f);
          azh r = azh.a(seed);
          StringBuilder b = new StringBuilder("loot\t" + p[1] + "\t" + p[2] + "\t" + seed + "\t");
          for (cwq st : t.a(q, r)) b.append(st).append(' ').append(st.d()).append(';');
          out.println(b + "\t" + r.f());
        }
        h.at();
      }
      case "push" -> {
        // push 名字 炸的地方x y z TNT在x y z：爆炸（4 级）把旁边点着的 TNT 推成多快
        cle t = new cle(level, Double.parseDouble(p[5]), Double.parseDouble(p[6]), Double.parseDouble(p[7]), null);
        t.i(new fbb(0, 0, 0));
        level.b(t);
        level.a((bum) null, Double.parseDouble(p[2]), Double.parseDouble(p[3]), Double.parseDouble(p[4]), 4f, dgj.a.values()[0]);
        out.println("push\t" + p[1] + "\t" + String.join(",", Arrays.copyOfRange(p, 2, 8)) + "\t" + v(t.dy()) + "\t" + t.dQ());
        t.at();
      }
      case "launch" -> {
        // launch yaw pitch：站在这里扔 5 次，从哪出来、多快（有一点随机的散布）
        are pl = player(level);
        pl.a_(8.5, -60, 8.5);
        pl.v(Float.parseFloat(p[1]));
        pl.w(Float.parseFloat(p[2]));
        for (int i = 0; i < 5; i++) {
          cpn h = new cpn(pl, level, 0, 0);
          out.println("launch\t" + p[1] + "\t" + p[2] + "\t" + pl.dE() + "\t" + at(h) + "\t" + v(h.dy()));
          h.at();
        }
      }
      case "reel" -> {
        // reel 玩家x y z 钩x y z：有鱼的时候收线，东西飞过来的速度；钩着一头牛的时候收线，牛的速度；都没有的时候掉几点耐久
        are pl = player(level);
        pl.a_(Double.parseDouble(p[1]), Double.parseDouble(p[2]), Double.parseDouble(p[3]));
        StringBuilder b = new StringBuilder("reel\t" + String.join(",", Arrays.copyOfRange(p, 1, 7)));
        for (int k = 0; k < 4; k++) {
          cpn h = hook(level, 0, 0, 1);
          h.a_(Double.parseDouble(p[4]), Double.parseDouble(p[5]), Double.parseDouble(p[6]));
          bum c = null;
          if (k == 0) put(cpn.class, "i", h, 10);
          if (k == 1) {
            c = make(cow, level);
            put(cpn.class, "n", h, c);
          }
          if (k == 2) h.d(true);
          int wear = h.a(new cwq(cwu.rS));
          b.append('\t').append(wear);
          if (k == 1) b.append(',').append(v(c.dy()));
          if (k == 0)
            for (Object o : level.a(cld.class, new faw(h.dA() - 1, h.dC() - 1, h.dG() - 1, h.dA() + 1, h.dC() + 1, h.dG() + 1), x -> true)) {
              b.append(',').append(v(((bum) o).dy()));
              ((bum) o).at();
            }
        }
        out.println(b);
      }
      default -> throw new RuntimeException(p[0]);
    }
  }
}
