import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

/**
 * v19：在原版服务端进程里导出附魔台、铁砧、砂轮、附魔加成的数（tools/vanilla/make-ench-fixture.py 调用，运行方式和 GrowthDump 一样）。
 * 参数：要跑的东西（一行一条）、输出文件。物品都用 SNBT 写。
 *
 * 混淆后的名字（1.21.4）：csz EnchantmentMenu（m/n/o 三个选项的等级 / 线索附魔 / 线索等级，t 种子）、csg AnvilMenu（m() 花多少级）、
 * ctd GrindstoneMenu、ddc EnchantmentHelper、dda Enchantment、cwq ItemStack、cox Inventory、csq ContainerLevelAccess、
 * uo TagParser、jt$a HolderLookup.Provider、kf RegistryAccess、ke Registry、btc DamageSource、buu EquipmentSlot、bvi LivingEntity
 */
public class EnchDump {
  static ard level;
  static kf reg;
  static final Pattern ID = Pattern.compile("minecraft:enchantment / ([a-z0-9_:.]+)");

  static cwq item(String snbt) throws Exception {
    return snbt.equals("-") ? cwq.j : cwq.a((jt.a) reg, (tq) uo.a(snbt));
  }

  static String ench(jr<dda> h) {
    Matcher m = ID.matcher(h.toString());
    m.find();
    return m.group(1).replace("minecraft:", "");
  }

  /** 物品|个数|耐久|修理费|名字|附魔 */
  static String show(cwq s) {
    if (s.f()) return "-";
    TreeMap<String, Integer> e = new TreeMap<>();
    ddg d = ddc.b(s);
    for (jr<dda> h : d.a()) e.put(ench(h), d.a(h));
    StringBuilder b = new StringBuilder();
    e.forEach((k, v) -> b.append(b.length() > 0 ? "," : "").append(k).append(':').append(v));
    Object cost = s.a(kv.s, 0);
    Object name = s.a((ku) kv.g, null);
    return s.toString().replaceAll("^\\d+ ", "") + "|" + s.M() + "|" + s.o() + "|" + cost + "|" + (name == null ? "" : ((wp) name).getString()) + "|" + b;
  }

  static Object get(Class<?> c, String n, Object o) throws Exception {
    Field f = c.getDeclaredField(n);
    f.setAccessible(true);
    return f.get(o);
  }

  static void set(int x, int y, int z, String name) {
    for (Object o : (Iterable<?>) djn.q)
      if (((dwy) o).b().toString().equals("Block{minecraft:" + name + "}")) {
        level.a(new ji(x, y, z), ((dwy) o).b().m(), 18);
        return;
      }
    throw new RuntimeException(name);
  }

  static bum entity(String kind) throws Exception {
    for (Field f : but.class.getDeclaredFields()) {
      if (!Modifier.isStatic(f.getModifiers()) || f.getType() != but.class) continue;
      f.setAccessible(true);
      Object type = f.get(null);
      if (!type.toString().equals("entity.minecraft." + kind)) continue;
      for (Method m : but.class.getDeclaredMethods())
        if (m.getParameterCount() == 2 && m.getParameterTypes()[0] == dgj.class && m.getParameterTypes()[1] == bus.class && !Modifier.isStatic(m.getModifiers())) return (bum) m.invoke(type, level, bus.values()[0]);
    }
    throw new RuntimeException(kind);
  }

  static btc source(String type, bum direct, bum owner) throws Exception {
    for (Object r : (Iterable<?>) reg.a().map(d -> d.b()).toList()) {
      ke<?> k = (ke<?>) r;
      if (!k.g().toString().contains("minecraft:damage_type")) continue;
      for (Object v : k) if (k.getClass() != null && ((ke) k).b(v).toString().equals("minecraft:" + type)) return new btc(((ke) k).e(v), direct, owner);
    }
    throw new RuntimeException(type);
  }

  public static void main(String[] a) throws Exception {
    PrintWriter out = new PrintWriter(a[1], "UTF-8");
    List<String> lines = Files.readAllLines(Path.of(a[0]));
    new Thread(() -> {
      try {
        net.minecraft.server.Main.main(new String[] {"--nogui"});
      } catch (Throwable t) {
        t.printStackTrace();
      }
    }).start();
    while (!Files.exists(Path.of("go"))) Thread.sleep(200);
    net.minecraft.server.MinecraftServer srv = (net.minecraft.server.MinecraftServer) XpDump.server();
    level = srv.J();
    reg = level.K_();
    CompletableFuture<Void> done = new CompletableFuture<>();
    srv.execute(() -> {
      try {
        Object profile = Class.forName("com.mojang.authlib.GameProfile").getConstructor(UUID.class, String.class).newInstance(new UUID(1, 2), "probe");
        are p = null;
        for (Constructor<?> c : are.class.getDeclaredConstructors()) p = (are) c.newInstance(srv, level, profile, aqo.a());
        for (String l : lines)
          try {
            out.println(run(p, l.split("\t")));
          } catch (Throwable t) {
            System.err.println("ERR " + l);
            t.printStackTrace();
            out.println("ERR");
          }
      } catch (Throwable t) {
        System.err.println("ERR");
        t.printStackTrace();
      }
      done.complete(null);
    });
    done.get();
    out.close();
    System.out.println("ENCH DONE");
    System.out.flush();
    Runtime.getRuntime().halt(0);
  }

  static csz table;

  static String run(are p, String[] a) throws Exception {
    StringBuilder b = new StringBuilder();
    switch (a[0]) {
      case "block":
        set(Integer.parseInt(a[1]), Integer.parseInt(a[2]), Integer.parseInt(a[3]), a[4]);
        return "";
      // 附魔台：位置、种子、物品 → 三个选项的等级、线索，再加上每个选项真正会得到的
      case "table": {
        ji pos = new ji(Integer.parseInt(a[1]), Integer.parseInt(a[2]), Integer.parseInt(a[3]));
        csz m = new csz(0, (cox) p.gi(), csq.a((dgj) level, pos));
        cwq st = item(a[5]);
        ((csx) get(csz.class, "t", m)).a(Integer.parseInt(a[4]));
        ((bse) get(csz.class, "q", m)).a(0, st);
        Method list = csz.class.getDeclaredMethod("a", kf.class, cwq.class, int.class, int.class);
        list.setAccessible(true);
        for (int i = 0; i < 3; i++) {
          b.append(i > 0 ? ";" : "").append(m.m[i]);
          if (m.m[i] == 0) continue;
          for (Object o : (List<?>) list.invoke(m, reg, st, i, m.m[i])) b.append(' ').append(ench(((ddd) o).a)).append(':').append(((ddd) o).b);
        }
        return b.toString();
      }
      case "anvil": {
        csg m = new csg(0, (cox) p.gi(), csq.a);
        bse in = (bse) get(cth.class, "s", m);
        in.a(0, item(a[1]));
        in.a(1, item(a[2]));
        if (a.length > 3 && !a[3].isEmpty()) m.a(a[3]);
        return m.m() + ";" + show(((bse) get(cth.class, "t", m)).a(0));
      }
      case "grind": {
        ctd m = new ctd(0, (cox) p.gi(), csq.a);
        bse in = (bse) get(ctd.class, "v", m);
        in.a(0, item(a[1]));
        in.a(1, item(a[2]));
        return show(((bse) get(ctd.class, "u", m)).a(0));
      }
      // 武器打某种生物：伤害、击退；direct 是箭的话就是射中
      case "hit": {
        cwq w = item(a[1]);
        bum v = entity(a[2]);
        btc src = a[3].equals("arrow") ? source("arrow", entity("arrow"), p) : source("player_attack", p, p);
        float base = Float.parseFloat(a[4]);
        return ddc.a(level, w, v, src, base) + " " + ddc.d(level, w, v, src, 0f);
      }
      // 穿着盔甲受某种伤：减伤点数；真的打一下剩多少血
      case "armor": {
        bvi z = (bvi) entity("zombie");
        for (int i = 0; i < 4; i++) if (!a[3 + i].equals("-")) z.a(buu.a(new String[] {"feet", "legs", "chest", "head"}[i]), item(a[3 + i]));
        btc src = source(a[1], null, null);
        float prot = ddc.b(level, z, src);
        return prot + " " + ddc.a(level, z, src);
      }
      // 每级最少、最多要多少，铁砧上一级多少钱
      case "costs": {
        TreeSet<String> rows = new TreeSet<>();
        for (Object r : reg.a().map(d -> d.b()).toList()) {
          ke<?> k = (ke<?>) r;
          if (!k.g().toString().endsWith("minecraft:enchantment]")) continue;
          for (Object v : k) {
            dda e = (dda) v;
            StringBuilder s = new StringBuilder(((ke) k).b(v).toString().replace("minecraft:", "") + ":" + e.b() + ":" + e.c());
            for (int l = 1; l <= e.e(); l++) s.append(":").append(e.b(l)).append("-").append(e.c(l));
            rows.add(s.toString());
          }
        }
        return String.join(" ", rows);
      }
      // 属性加成：[属性 加多少 怎么加]
      case "attr": {
        TreeSet<String> rows = new TreeSet<>();
        ddc.a(item(a[1]), buu.a(a[2]), (x, y) -> {
          Matcher m = Pattern.compile("/ minecraft:([a-z_]+)").matcher(x.toString());
          m.find();
          rows.add(m.group(1) + " " + y.toString().replaceAll(".*amount=([^,\\]]+).*operation=([A-Z_]+).*", "$1 $2"));
        });
        return String.join(";", rows);
      }
    }
    throw new RuntimeException(a[0]);
  }
}
