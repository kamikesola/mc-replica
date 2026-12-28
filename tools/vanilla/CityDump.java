import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v36：末地城、潜影贝、潜影贝导弹、鞘翅、烟花。在原版服务端进程里直接调（tools/vanilla/make-city-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   epl EndCityStructure、epk EndCityPieces（$a 一块，a(…) 从一点开始拼）、enx TemplateStructurePiece（a 模板名、d 位置）、eof 攒零件的
 *   cmf Shulker（t() 贴着哪面、gy() 开了多少、cj 真的开到多少、$a 开火）、cpu ShulkerBullet（b 追谁、c 往哪飞、d 还走几步）
 *   cpm FireworkRocketEntity（d 飞了多久、e 能飞多久）、ckw ItemFrame、bvi.n(fbb) 滑翔时速度怎么变
 */
public class CityDump extends DragonDump {
  static List<enr> pieces(long seed, ji at, int rot) {
    List<enr> l = new ArrayList<>();
    azh r = new ecu(seed); // 结构起点用的是老的那种随机数
    epk.a(nether.r(), at, dqf.values()[rot], l, r);
    return l;
  }
  static String lay(List<enr> l) throws Exception {
    StringBuilder b = new StringBuilder();
    for (enr q : l) b.append(get(enx.class, "a", q)).append(',').append(((enx) q).d().u() + "," + ((enx) q).d().v() + "," + ((enx) q).d().w()).append(',').append(((enx) q).a().ordinal()).append(',').append(box(q.f())).append(';');
    return b.toString();
  }
  static cmf shulker(ard level, String at, long seed) throws Exception {
    cmf m = new cmf(but.bb, level);
    String[] p = at.split(",");
    m.a_(d(p[0]), d(p[1]), d(p[2]));
    put(bum.class, "ae", m, azh.a(seed));
    return m;
  }
  static void blocks(ard level, String list, boolean on) {
    if (!list.equals("-")) for (String t : list.split(";")) {
      String[] q = t.split(",");
      level.a(new ji(Integer.parseInt(q[0]), Integer.parseInt(q[1]), Integer.parseInt(q[2])), on ? parse(q[3]) : djp.a.m(), 2 | 16);
    }
  }
  static String dirOf(cpu e) throws Exception { Object d = get(cpu.class, "c", e); return d == null ? "-" : ((jn) d).c(); }
  static ccg goalOf(String c, cmf m) throws Exception {
    Constructor<?> k = Class.forName(c).getDeclaredConstructors()[0];
    k.setAccessible(true);
    return (ccg) k.newInstance(m);
  }

  static void city(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "city" -> {
        // city 名字 种子 x y z 转多少：由哪些块拼成
        out.println("city\t" + p[1] + "\t" + lay(pieces(Long.parseLong(p[2]), new ji(Integer.parseInt(p[3]), Integer.parseInt(p[4]), Integer.parseInt(p[5])), Integer.parseInt(p[6]))));
      }
      case "site" -> {
        // site 名字 格子x 格子z：真的末地里这一格抽中哪个区块；放不放得了；放在多高、朝哪、多少块
        dfp at = new eoi(20, 11, eoj.b, 10387313).a(srv.a(dgj.k).E(), Integer.parseInt(p[2]) * 20, Integer.parseInt(p[3]) * 20);
        ard end = srv.a(dgj.k);
        enn s = registries.e(mc.aU).a(akv.a("end_city"));
        ara source = (ara) by(end, ara.class);
        dyu g = (dyu) by(source, dyu.class);
        edh rnd = (edh) by(source, edh.class);
        env e = s.a(registries.e(mc.aU).e(s), dgj.k, registries, g, g.d(), rnd, end.r(), end.E(), at, 0, end, b -> s.a().a(b));
        out.println("site\t" + p[1] + "\t" + end.E() + "\t" + at.h + "," + at.i + "\t" + (e.b() ? e.i().size() + "," + ((enx) e.i().get(0)).d().u() + "," + ((enx) e.i().get(0)).d().v() + "," + ((enx) e.i().get(0)).d().w() + "," + ((enx) e.i().get(0)).a().ordinal() : "-"));
      }
      case "built" -> {
        // built 名字 种子 x y z 转多少 地形种子：放进一片乱七八糟的地形里，每个区块一个指纹；箱子、潜影贝、展示框
        long seed = Long.parseLong(p[2]);
        int terrain = Integer.parseInt(p[7]);
        List<enr> l = pieces(seed, new ji(Integer.parseInt(p[3]), Integer.parseInt(p[4]), Integer.parseInt(p[5])), Integer.parseInt(p[6]));
        eof f = new eof();
        for (enr q : l) f.a(q);
        enn end = registries.e(mc.aU).a(akv.a("end_city"));
        KINDS.put("end_city", end);
        env s = new env(end, new dfp(0, 0), 0, f.a());
        enf b = s.a();
        int x0 = b.h() >> 4, x1 = b.k() >> 4, z0 = b.j() >> 4, z1 = b.m() >> 4;
        for (int cx = x0 - 1; cx <= x1 + 1; cx++) for (int cz = z0 - 1; cz <= z1 + 1; cz++) level.a(cx, cz);
        String[] junk = {"stone", "end_stone", "glass", "obsidian"};
        List<ji> dirt = new ArrayList<>();
        for (enr q : l) for (int x = q.f().h(); x <= q.f().k(); x++) for (int y = q.f().i(); y <= q.f().l(); y++) for (int z = q.f().j(); z <= q.f().m(); z++) {
          int k = hash(x, terrain + y * 7, z, 40);
          if (k < 4) { ji at = new ji(x, y, z); level.a(at, parse(junk[k]), 2 | 16); dirt.add(at); }
        }
        List<bum> made = new ArrayList<>();
        dhh region = (dhh) java.lang.reflect.Proxy.newProxyInstance(dhh.class.getClassLoader(), new Class<?>[] {dhh.class}, (self, m, args) -> {
          boolean set = m.getReturnType() == boolean.class && args != null && args.length >= 3 && args[0] instanceof ji && args[1] instanceof dwy && args[2] instanceof Integer;
          if (set) args[2] = (Integer) args[2] | 16;
          if (args != null && args.length == 1 && args[0] instanceof bum e) { made.add(e); return true; }
          Object v = m.invoke(level, args);
          return set ? Boolean.TRUE : v;
        });
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          eds r = new eds(new edu(0L));
          long deco = r.a(seed, cx * 16, cz * 16);
          r.b(deco, index("end_city"), step("end_city"));
          s.a(region, level.b(), gen, r, new enf(cx * 16, 1, cz * 16, cx * 16 + 15, 255, cz * 16 + 15), new dfp(cx, cz));
        }
        StringBuilder things = new StringBuilder(), mobs = new StringBuilder(), o = new StringBuilder();
        PrintWriter full = System.getenv("FULL") == null ? null : new PrintWriter(System.getenv("FULL") + p[1] + ".txt");
        for (int cx = x0; cx <= x1; cx++) for (int cz = z0; cz <= z1; cz++) {
          int h = 0x811c9dc5, count = 0;
          for (int y = b.i(); y <= b.l(); y++) for (int z = cz * 16; z < cz * 16 + 16; z++) for (int x = cx * 16; x < cx * 16 + 16; x++) {
            ji at = new ji(x, y, z);
            String t = str(level.a_(at)).replace("minecraft:", "");
            if (level.c_(at) instanceof duh c) things.append(x + "," + y + "," + z + "," + String.valueOf(get(dvi.class, "l", c)).replaceAll(".*minecraft:(chests/[a-z_]+).*", "$1") + "," + get(dvi.class, "m", c) + ";");
            if (t.endsWith("air")) continue;
            h = fnv(h, x + "," + y + "," + z + "," + t + ";");
            count++;
            if (full != null) full.println(x + "," + y + "," + z + "," + t);
          }
          o.append(cx + "," + cz + "," + count + "," + Integer.toHexString(h) + ";");
        }
        if (full != null) full.close();
        for (bum e : made) mobs.append(e instanceof ckw k ? "frame," + xyz(k.dv()) + "," + k.cO().c() + "," + k.A().toString().replaceAll("minecraft:|\\d+ ", "") + ";" : "shulker," + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + ";");
        for (enr q : l) for (int x = q.f().h(); x <= q.f().k(); x++) for (int y = q.f().l(); y >= q.f().i(); y--) for (int z = q.f().j(); z <= q.f().m(); z++) level.a(new ji(x, y, z), djp.a.m(), 2 | 16);
        out.println("built\t" + p[1] + "\t" + index("end_city") + "\t" + o + "\t" + things + "\t" + mobs);
      }
      case "stick" -> {
        // stick 名字 种子 x,y,z 方块：贴得住哪一面；贴不住就挪，挪到哪、贴着哪面
        blocks(level, p[4], true);
        cmf m = shulker(level, p[3], Long.parseLong(p[2]));
        level.b(m);
        jn f = (jn) method(cmf.class, "h", ji.class).invoke(m, m.dv());
        StringBuilder b = new StringBuilder(f == null ? "-" : f.c());
        for (int i = 0; i < 6; i++) {
          boolean ok = (Boolean) method(cmf.class, "p").invoke(m);
          b.append(';').append(ok ? xyz(m.dv()) + "," + m.t().c() : "-");
        }
        m.at();
        blocks(level, p[4], false);
        out.println("stick\t" + p[1] + "\t" + b);
      }
      case "lid" -> {
        // lid 名字 面 每一 tick 想开多少：真的开到多少、碰撞箱、旁边的东西被推了多远
        cmf m = shulker(level, "8.5,-50,8.5", 1);
        method(cmf.class, "a", jn.class).invoke(m, jn.valueOf(p[2].toUpperCase()));
        StringBuilder b = new StringBuilder();
        for (String t : p[3].split(",")) {
          m.b(Integer.parseInt(t));
          method(cmf.class, "gu").invoke(m);
          method(cmf.class, "gv").invoke(m);
          faw q = m.cR();
          b.append(get(cmf.class, "cj", m) + "," + q.a + "," + q.b + "," + q.c + "," + q.d + "," + q.e + "," + q.f + "," + m.h(bwq.a) + ";");
        }
        out.println("lid\t" + p[1] + "\t" + b);
      }
      case "fire" -> {
        // fire 名字 种子 离多远 多少tick：盯上人以后，每一颗导弹是第几 tick 发的
        cmf m = shulker(level, "8.5,-50,8.5", Long.parseLong(p[2]));
        level.b(m);
        bum pl = make(TYPES.get("pig"), level);
        pl.a_(8.5 + d(p[3]), -50, 8.5);
        m.h((bvi) pl);
        ccg g = goalOf("cmf$a", m);
        StringBuilder b = new StringBuilder();
        if (g.b()) {
          g.d();
          for (int i = 0; i < Integer.parseInt(p[4]) && g.b(); i++) {
            int n = all(level, "shulker_bullet").size();
            g.a();
            if (all(level, "shulker_bullet").size() > n) b.append(i).append(';');
          }
          b.append(method(cmf.class, "gy").invoke(m)).append(m.O_() == null ? ";lost" : ";keep");
        }
        for (bum e : all(level, "shulker_bullet")) e.at();
        m.at();
        out.println("fire\t" + p[1] + "\t" + b);
      }
      case "bullet" -> {
        // bullet 名字 种子 从哪 轴 目标（x,y,z） 方块 多少tick：每 tick 在哪、往哪飞、还走几步；最后目标还剩多少血、中了什么效果
        blocks(level, p[6], true);
        cmf m = shulker(level, p[3], 1);
        bvi pig = (bvi) make(TYPES.get("pig"), level);
        String[] q = p[5].split(",");
        pig.a_(d(q[0]), d(q[1]), d(q[2]));
        level.b(pig);
        var axis = (p[4].equals("x") ? jn.f : p[4].equals("y") ? jn.b : jn.d).o();
        cpu e = new cpu(level, m, pig, axis);
        put(bum.class, "ae", e, azh.a(Long.parseLong(p[2])));
        put(cpu.class, "c", e, jn.b);
        method(cpu.class, "a", axis.getDeclaringClass()).invoke(e, axis);
        level.b(e);
        StringBuilder b = new StringBuilder(v3(e.dt()) + "," + dirOf(e) + "," + get(cpu.class, "d", e) + ";");
        for (int i = 0; i < Integer.parseInt(p[7]) && !e.dQ(); i++) {
          e.h();
          b.append(v3(e.dt()) + "," + dirOf(e) + "," + get(cpu.class, "d", e) + ";");
        }
        b.append(e.dQ() ? "gone" : "flying").append('\t').append(pig.eD()).append('\t').append(pig.c(btt.y) == null ? "-" : pig.c(btt.y).d() + "," + pig.c(btt.y).e());
        e.at();
        pig.at();
        blocks(level, p[6], false);
        out.println("bullet\t" + p[1] + "\t" + b);
      }
      case "glide" -> {
        // glide 名字 vx,vy,vz 多少tick 朝哪（tick:yaw,pitch;…） 烟花（第几tick,能飞多久;… 或 -）：每 tick 的速度
        are pl = stand(level, "8.5,100,8.5,0,0", false);
        mute(pl);
        pl.gp();
        String[] q = p[2].split(",");
        fbb v = new fbb(d(q[0]), d(q[1]), d(q[2]));
        Map<Integer, String> looks = new HashMap<>(), rockets = new HashMap<>();
        for (String t : p[4].split(";")) looks.put(Integer.parseInt(t.split(":")[0]), t.split(":")[1]);
        if (!p[5].equals("-")) for (String t : p[5].split(";")) rockets.put(Integer.parseInt(t.split(",")[0]), t.split(",")[1]);
        List<cpm> live = new ArrayList<>();
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < Integer.parseInt(p[3]); i++) {
          if (looks.containsKey(i)) { String[] l = looks.get(i).split(","); pl.v(Float.parseFloat(l[0])); pl.w(Float.parseFloat(l[1])); }
          if (rockets.containsKey(i)) {
            cpm r = new cpm(level, new cwq(cwu.vt), pl);
            put(cpm.class, "e", r, Integer.parseInt(rockets.get(i)));
            live.add(r);
          }
          v = (fbb) method(bvi.class, "n", fbb.class).invoke(pl, v);
          pl.i(v);
          for (cpm r : new ArrayList<>(live)) { r.h(); if (r.dQ()) live.remove(r); }
          v = pl.dy();
          b.append(f9(v.d) + "," + f9(v.e) + "," + f9(v.f) + ";");
        }
        out.println("glide\t" + p[1] + "\t" + b);
      }
      case "rocket" -> {
        // rocket 名字 几级 x,y,z 方块：没人骑的烟花：一开始的速度、能飞多久，每 tick 在哪
        blocks(level, p[4], true);
        cwq st = new cwq(cwu.vt);
        st.b(kv.af, new czg(Integer.parseInt(p[2]), List.of()));
        String[] q = p[3].split(",");
        cpm e = new cpm(level, d(q[0]), d(q[1]), d(q[2]), st);
        StringBuilder b = new StringBuilder(e.dy().d + "," + e.dy().e + "," + e.dy().f + "," + get(cpm.class, "e", e) + ";");
        for (int i = 0; i < 200 && !e.dQ(); i++) { e.h(); b.append(f9(e.dA()) + "," + f9(e.dC()) + "," + f9(e.dG()) + ";"); }
        blocks(level, p[4], false);
        out.println("rocket\t" + p[1] + "\t" + b);
      }
      default -> drake(level, p, out);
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
          else city(level, p, out);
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
