import java.io.*;
import java.lang.reflect.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;

/**
 * v40：村庄、村民、交易（tools/vanilla/make-village-fixture.py 调用）。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 */
public class VillageDump extends PetDump {
  static final String[] VILLAGES = {"plains", "desert", "savanna", "snowy", "taiga"};

  static void village(ard level, String[] p, PrintWriter out) throws Throwable {
    prepare(level);
    switch (p[0]) {
      case "lay" -> {
        // lay 名字 格子x 格子z：村庄的网格里这一格抽中的区块，真的放了哪种村庄，由哪些零件拼成；每块和旁边接着的地方（地形给它让位置要用）
        int gx = Integer.parseInt(p[2]), gz = Integer.parseInt(p[3]);
        Random r = new Random(gx * 341873128712L + gz * 132897987541L + level.E() + 10387312);
        int cx = gx * 34 + r.nextInt(26), cz = gz * 34 + r.nextInt(26);
        dyt chunk = level.a(cx, cz, dzu.d, true);
        String id = "-";
        env s = null;
        ke<enn> reg = registries.e(mc.aU);
        for (Map.Entry<enn, env> e : chunk.g().entrySet()) if (e.getValue().b() && reg.b(e.getKey()).toString().contains("village")) {
          id = reg.b(e.getKey()).toString().replace("minecraft:", "");
          s = e.getValue();
        }
        StringBuilder b = new StringBuilder();
        if (s != null) for (enr q : s.i()) {
          enj j = (enj) q;
          b.append(j.b().toString().replaceAll("^(\\w+)\\[Left\\[(.*)\\]\\]$", "$2").replaceAll("^.*Feature\\[.*$", "feature").replace("minecraft:", "")).append(",").append(j.c().u() + "," + j.c().v() + "," + j.c().w()).append(",").append(j.a().ordinal()).append(",").append(box(j.f())).append(",").append(j.d());
          for (eoq k : j.e()) b.append(",").append(k.a() + ":" + k.b() + ":" + k.c());
          b.append(";");
        }
        out.println("lay\t" + p[1] + "\t" + cx + "," + cz + "\t" + id + "\t" + b);
      }
      case "real" -> {
        // real 名字 cx cz y0 y1：生成好的一个区块里这几层每一格是什么；箱子的种子；自带的生物
        int cx = Integer.parseInt(p[2]), cz = Integer.parseInt(p[3]), y0 = Integer.parseInt(p[4]), y1 = Integer.parseInt(p[5]);
        for (int x = cx - 1; x <= cx + 1; x++) for (int z = cz - 1; z <= cz + 1; z++) level.d(x, z);
        StringBuilder b = new StringBuilder(), things = new StringBuilder(), mobs = new StringBuilder();
        String last = null;
        int n = 0;
        for (int y = y0; y <= y1; y++) for (int i = 0; i < 256; i++) {
          ji at = new ji(cx * 16 + (i & 15), y, cz * 16 + (i >> 4));
          String t = str(level.a_(at)).replace("minecraft:", "");
          if (level.c_(at) instanceof dvi c) things.append(at.u() + "," + at.v() + "," + at.w() + "," + String.valueOf(get(dvi.class, "l", c)).replaceAll(".*minecraft:(chests/[a-z_/]+).*", "$1") + "," + get(dvi.class, "m", c) + ";");
          if (t.equals(last)) n++;
          else {
            if (last != null) b.append(last).append('*').append(n).append(';');
            last = t;
            n = 1;
          }
        }
        b.append(last).append('*').append(n).append(';');
        for (Object q : level.a(bum.class, new faw(cx * 16, y0, cz * 16, cx * 16 + 16, y1 + 1, cz * 16 + 16))) {
          bum e = (bum) q;
          String id = TYPES.entrySet().stream().filter(x -> x.getValue() == e.aq()).findFirst().get().getKey();
          mobs.append(id + "," + r(e.dA()) + "," + r(e.dC()) + "," + r(e.dG()) + ";");
        }
        out.println("real\t" + p[1] + "\t" + b + "\t" + things + "\t" + mobs);
      }
      case "soft" -> {
        // soft 名字：哪些方块不挡路（原版 blocksMotion 是 false）；状态不一样的写明白
        Map<String, List<String>> no = new LinkedHashMap<>();
        Map<String, Integer> all = new HashMap<>();
        for (Object o : djn.q) {
          dwy st = (dwy) o;
          String n = str(st).replaceAll("\\[.*", "").replace("minecraft:", "");
          all.merge(n, 1, Integer::sum);
          if (!st.d()) no.computeIfAbsent(n, k -> new ArrayList<>()).add(str(st));
        }
        StringBuilder b = new StringBuilder();
        for (Map.Entry<String, List<String>> e : no.entrySet()) b.append(e.getKey()).append(e.getValue().size() == all.get(e.getKey()) ? "" : "?").append(';');
        out.println("soft\t" + p[1] + "\t" + b);
      }
      case "trades" -> {
        // trades 名字：每种职业、每一级会挂出来的买卖（原版 VillagerTrades.TRADES）
        StringBuilder b = new StringBuilder();
        for (Map.Entry<?, ?> e : ((Map<?, ?>) coo.a).entrySet()) levels(b, ((com) e.getKey()).a(), (Map<?, ?>) e.getValue());
        levels(b, "wandering_trader", (Map<?, ?>) (Object) coo.b);
        out.println("trades\t" + p[1] + "\t" + b.toString().replace("\n", "\\n"));
      }
      case "offers" -> {
        // offers 名字 职业 哪里的 种子：从学徒升到大师，一级一级挂出什么来
        coj v = villager(level, p[2], p[3], 1);
        seed(v, Long.parseLong(p[4]));
        StringBuilder b = new StringBuilder();
        for (int lv = 1; lv <= 5; lv++) {
          v.a(v.gC().a(lv));
          if (lv > 1) up(v, "gz", new Class<?>[0]);
          for (dfg o : v.gu().subList(b.isEmpty() ? 0 : count, v.gu().size())) b.append(lv).append(',').append(offer(o)).append(';');
          count = v.gu().size();
        }
        out.println("offers\t" + p[1] + "\t" + b);
      }
      case "gossip" -> {
        // gossip 名字 一串动作：a种类:多少 听说；d 过一天；x种类 忘掉。每做一步记一次名声（全部的、只算贸易的）
        cei g = new cei();
        java.util.UUID who = new java.util.UUID(1, 2);
        StringBuilder b = new StringBuilder();
        for (String op : p[2].split(",")) {
          String[] a = op.substring(1).split(":");
          if (op.charAt(0) == 'a') g.a(who, cej.values()[Integer.parseInt(a[0])], Integer.parseInt(a[1]));
          else if (op.charAt(0) == 'd') g.b();
          else g.a(who, cej.values()[Integer.parseInt(a[0])]);
          b.append(g.a(who, k -> true)).append(' ').append(g.a(who, k -> k == cej.e)).append(',');
        }
        out.println("gossip\t" + p[1] + "\t" + b);
      }
      case "price" -> {
        // price 名字 原价 最多几次 涨价系数 一串动作：u 卖掉一次；r 补货；d 只算抢手程度；s几 特价；c 特价清掉
        dfg o = new dfg(new dfe(cwu.pf, Integer.parseInt(p[2])), new cwq(cwu.pg), Integer.parseInt(p[3]), 1, Float.parseFloat(p[4]));
        StringBuilder b = new StringBuilder();
        for (String op : p[5].split(",")) {
          switch (op.charAt(0)) {
            case 'u' -> o.l();
            case 'r' -> o.j();
            case 'd' -> o.g();
            case 's' -> o.a(Integer.parseInt(op.substring(1)));
            default -> o.n();
          }
          b.append(o.b().M()).append(' ').append(o.m()).append(' ').append(o.r() ? 1 : 0).append(',');
        }
        out.println("price\t" + p[1] + "\t" + b);
      }
      case "types" -> {
        // types 名字：每个群系的人是哪里人
        StringBuilder b = new StringBuilder();
        ke<dhl> biomes = level.K_().e(mc.aI);
        for (akv k : biomes.i()) b.append(k).append(' ').append(mb.w.b(cop.a(biomes.e(biomes.a(k))))).append(';');
        out.println("types\t" + p[1] + "\t" + b);
      }
      case "faces" -> {
        // faces 名字：按形状挡光的状态，六个面各挡住哪几个四分之一（jn 的顺序：下上北南西东；一面四位，两个方向坐标小的在前）
        StringBuilder b = new StringBuilder();
        for (Object o : mb.e) for (Object so : ((djn) o).l().a()) {
          dwy s = (dwy) so;
          StringBuilder m = new StringBuilder();
          for (jn d : jn.values()) {
            int bits = 0;
            for (faw x : esr.a(s, d).e()) {
              double[][] r = {{x.a, x.d}, {x.b, x.e}, {x.c, x.f}};
              int ax = d.ordinal() / 2 == 0 ? 1 : d.ordinal() / 2 == 1 ? 2 : 0;
              double[] p1 = r[ax == 0 ? 1 : 0], p2 = r[ax == 2 ? 1 : 2];
              for (int i = 0; i < 4; i++) {
                double u = (i & 1) * 0.5, w = (i >> 1) * 0.5;
                if (p1[0] <= u && p1[1] >= u + 0.5 && p2[0] <= w && p2[1] >= w + 0.5) bits |= 1 << i;
              }
            }
            m.append(Integer.toHexString(bits));
          }
          if (!m.toString().equals("000000")) b.append(s).append(' ').append(m).append(';');
        }
        out.println("faces\t" + p[1] + "\t" + b);
      }
      case "plan" -> {
        // plan 名字：大人、小孩这会儿该干什么（原版 Schedule）
        StringBuilder b = new StringBuilder();
        for (int t = 0; t < 24000; t += 250) b.append(mb.C.b(cqr.f.a(t))).append(' ').append(mb.C.b(cqr.e.a(t))).append(';');
        for (int t : new int[] {9, 10, 11, 1999, 2000, 2999, 3000, 5999, 6000, 8999, 9000, 9999, 10000, 10999, 11000, 11999, 12000, 23999}) b.append(t).append(' ').append(mb.C.b(cqr.f.a(t))).append(' ').append(mb.C.b(cqr.e.a(t))).append(';');
        out.println("plan\t" + p[1] + "\t" + b);
      }
      case "shop" -> {
        // shop 名字 职业 种子 一串动作：t世界第几tick:太阳走到哪；u第几条 卖掉一次；w 问要不要补货，要就补；n名声 按名声改价；z 改价清掉
        coj v = villager(level, p[2], "minecraft:plains", 1);
        seed(v, Long.parseLong(p[3]));
        v.gu();
        for (int lv = 2; lv <= 3; lv++) { v.a(v.gC().a(lv)); up(v, "gz", new Class<?>[0]); }
        StringBuilder b = new StringBuilder();
        long day = level.ae();
        for (String op : p[4].split(",")) {
          String[] a = op.substring(1).split(":");
          switch (op.charAt(0)) {
            case 't' -> { clock(level).a(Long.parseLong(a[0])); level.b(Long.parseLong(a[1])); }
            case 'u' -> v.gu().get(Integer.parseInt(a[0]) % v.gu().size()).l();
            case 'w' -> { if (v.gG()) v.gF(); }
            case 'n' -> { for (dfg o : v.gu()) o.a(-ayz.d((float) Integer.parseInt(a[0]) * o.p())); }
            default -> up(v, "gO", new Class<?>[0]);
          }
          for (dfg o : v.gu()) b.append(o.i()).append('/').append(o.m()).append('/').append(o.b().M()).append(' ');
          b.append(',');
        }
        level.b(day);
        out.println("shop\t" + p[1] + "\t" + b);
      }
      default -> throw new RuntimeException(p[0]);
    }
  }
  static evl clock(ard level) throws Exception {
    for (Field f : ard.class.getDeclaredFields()) if (f.getType() == evl.class) { f.setAccessible(true); return (evl) f.get(level); }
    throw new RuntimeException("evl");
  }
  static int count;
  static void levels(StringBuilder b, String who, Map<?, ?> m) throws Exception {
    for (int lv = 1; lv <= 5; lv++) {
      coo.g[] l = (coo.g[]) m.get(lv);
      if (l != null) for (coo.g g : l) b.append(who).append('|').append(lv).append('|').append(listing(g)).append('\n');
    }
  }
  static coj villager(ard level, String job, String type, int lv) throws Exception {
    coj v = (coj) make(TYPES.get("villager"), level);
    v.a_(100.5, 200, 100.5);
    v.a(new cok((cop) mb.w.a(akv.a(type)), (com) mb.x.a(akv.a(job)), lv));
    return v;
  }
  static String item(cwq s) {
    if (s.f()) return "-";
    StringBuilder b = new StringBuilder(s.toString().replace("minecraft:", ""));
    for (Object c : s.d().toString().equals("{}") ? List.of() : List.of(s.d())) b.append(' ').append(c.toString().replace("minecraft:", ""));
    return b.toString();
  }
  static String offer(dfg o) { return item(o.a()) + "," + item(o.c()) + "," + item(o.f()) + "," + o.k() + "," + o.q() + "," + o.p(); }
  static String listing(coo.g g) throws Exception {
    StringBuilder b = new StringBuilder(g.getClass().getName().replace("coo$", ""));
    for (Field f : g.getClass().getDeclaredFields()) {
      if (Modifier.isStatic(f.getModifiers())) continue;
      f.setAccessible(true);
      Object v = f.get(g);
      String s = v instanceof cwq q ? item(q) : v instanceof dfe c ? c.b() + " " + mb.g.b(c.a().a()) + " " + c.c() : v instanceof cwm i ? String.valueOf(mb.g.b(i)) : v instanceof Map<?, ?> m ? pairs(m) : String.valueOf(v);
      b.append('|').append(f.getName()).append('=').append(s.replace("minecraft:", ""));
    }
    return b.toString();
  }
  static String pairs(Map<?, ?> m) throws Exception {
    List<String> l = new ArrayList<>();
    for (Map.Entry<?, ?> e : m.entrySet()) l.add(mb.w.b((cop) e.getKey()) + ":" + (e.getValue() instanceof cwm i ? String.valueOf(mb.g.b(i)) : "[" + listing((coo.g) e.getValue()) + "]"));
    Collections.sort(l);
    return String.join(" ", l);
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
          else village(level, p, out);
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
