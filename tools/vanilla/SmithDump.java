import java.io.*;
import java.lang.invoke.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;

/**
 * v33：锻造台（SmithingMenu）。在原版服务端进程里直接调（tools/vanilla/make-smith-fixture.py 调用），帮手都在前面几个 Dump 里。
 *
 * 用到的混淆名（1.21.4，前面写过的不重复）：
 *   cud SmithingMenu、csd AbstractContainerMenu（k 全部格子、a(格, 键, 点法, 玩家) clicked、g() 手上拿着的、b(东西) setCarried）、cso ClickType（a 点、b Shift 点）
 *   cua Slot（g() 里面的东西、a(东西) 能不能放）、kv.U 纹饰、dex ArmorTrim（a() 材料、b() 样式）、bvi.aX 身子朝哪（yBodyRot）
 */
public class SmithDump extends BastionDump {
  static String name(Object holder, String reg) {
    Matcher m = Pattern.compile(reg + " / ([a-z0-9_:.]+)").matcher(holder.toString());
    return m.find() ? m.group(1).replace("minecraft:", "") : "?";
  }
  /** 物品|个数|耐久|修理费|名字|附魔|样式/材料 */
  static String show(cwq s) {
    if (s.f()) return "-";
    TreeMap<String, Integer> e = new TreeMap<>();
    ddg d = ddc.b(s);
    for (jr<dda> h : d.a()) e.put(name(h, "minecraft:enchantment"), d.a(h));
    StringBuilder b = new StringBuilder();
    e.forEach((k, v) -> b.append(b.length() > 0 ? "," : "").append(k).append(':').append(v));
    Object n = s.a((ku) kv.g, null);
    dex t = (dex) s.a((ku) kv.U, null);
    return s.toString().replaceAll("^\\d+ ", "").replace("minecraft:", "") + "|" + s.M() + "|" + s.o() + "|" + s.a(kv.s, 0) + "|" + (n == null ? "" : ((wp) n).getString()) + "|" + b + "|" + (t == null ? "" : name(t.b(), "minecraft:trim_pattern") + "/" + name(t.a(), "minecraft:trim_material"));
  }
  static cwq snbt(ard level, String s) throws Exception { return s.equals("-") ? cwq.j : cwq.a((jt.a) level.K_(), (tq) uo.a(s)); }
  static String all(csd m) {
    StringBuilder b = new StringBuilder();
    for (int i = 0; i < m.k.size(); i++) if (!m.k.get(i).g().f()) b.append(i).append('=').append(show(m.k.get(i).g())).append(';');
    return b + "手=" + show(m.g());
  }

  static void smith(ard level, String[] p, PrintWriter out) throws Throwable {
    are pl = stand(level, "300,-60,300", false);
    mute(pl);
    for (int i = 0; i < 36; i++) ((cox) pl.gi()).a(i, cwq.j);
    ji at = new ji(300, -60, 300);
    switch (p[0]) {
      case "accept" -> {
        // accept 名字：哪些物品能放进三个格子（名字 + 三位 0/1），全是 0 的不写
        cud m = new cud(0, (cox) pl.gi(), csq.a((dgj) level, at));
        StringBuilder b = new StringBuilder();
        for (Object o : mb.g) {
          cwq s = new cwq((cwm) o);
          String f = "";
          for (int i = 0; i < 3; i++) f += m.k.get(i).a(s) ? 1 : 0;
          if (!f.equals("000")) b.append(s.toString().replaceAll("^\\d+ ", "")).append(' ').append(f).append(';');
        }
        out.println("accept\t" + p[1] + "\t" + b);
      }
      case "smith" -> {
        // smith 名字 模板 底子 材料：结果
        cud m = new cud(0, (cox) pl.gi(), csq.a((dgj) level, at));
        for (int i = 0; i < 3; i++) m.k.get(i).e(snbt(level, p[2 + i]));
        out.println("smith\t" + p[1] + "\t" + show(m.k.get(3).g()));
      }
      case "clicks", "moves33" -> {
        // clicks 名字 格=东西;… 动作;…：p格,键 点一下，q格 Shift 点；每一下以后所有格子
        // moves33 名字 格=东西;… 动作;… 种类：别的台子也这么点（附魔台 csz、铁砧 csg、砂轮 ctd）；人没有经验
        String kind = p.length > 4 ? p[4] : "smithing_table";
        cox bag = (cox) pl.gi();
        csq here = csq.a((dgj) level, at);
        csd m = switch (kind) {
          case "enchanting_table" -> new csz(0, bag, here);
          case "anvil" -> new csg(0, bag, here);
          case "grindstone" -> new ctd(0, bag, here);
          default -> new cud(0, bag, here);
        };
        for (String s : p[2].split(";")) {
          int i = s.indexOf('=');
          m.k.get(Integer.parseInt(s.substring(0, i))).e(snbt(level, s.substring(i + 1)));
        }
        StringBuilder b = new StringBuilder(all(m));
        for (String s : p[3].split(";")) {
          String[] q = s.substring(1).split(",");
          if (s.charAt(0) == 'p') m.a(Integer.parseInt(q[0]), Integer.parseInt(q[1]), cso.a, pl);
          else m.a(Integer.parseInt(q[0]), 0, cso.b, pl);
          b.append('\t').append(all(m));
        }
        out.println(p[0] + "\t" + p[1] + "\t" + b);
      }
      case "turn33" -> {
        // turn33 名字 一开始身子朝哪 dx,dz,yaw,挥没挥手;…：每 tick 走到哪、看着哪边，身子转到哪边
        MethodHandle tick = MethodHandles.privateLookupIn(coy.class, MethodHandles.lookup()).findSpecial(bvi.class, "g", MethodType.methodType(float.class, float.class, float.class), coy.class);
        pl.aX = Float.parseFloat(p[2]);
        StringBuilder b = new StringBuilder();
        for (String s : p[3].split(";")) {
          String[] q = s.split(",");
          double dx = Double.parseDouble(q[0]), dz = Double.parseDouble(q[1]);
          pl.v(Float.parseFloat(q[2]));
          // LivingEntity.tick 里那一段（bvi.l），算出要转向哪，再交给 tickHeadTurn
          float sq = (float) (dx * dx + dz * dz), want = pl.aX, f = 0;
          if (sq > 0.0025000002f) {
            f = (float) Math.sqrt(sq) * 3f;
            float go = (float) ayz.d(dz, dx) * 57.295776f - 90f;
            float off = ayz.e(ayz.h(pl.dL()) - go);
            want = 95f < off && off < 265f ? go - 180f : go;
          }
          if (q[3].equals("1")) want = pl.dL();
          float r = (float) tick.invoke((coy) pl, want, f);
          b.append(pl.aX).append(';');
        }
        out.println("turn33\t" + p[1] + "\t" + b);
      }
      default -> jig(level, p, out);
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
          else smith(level, p, out);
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
