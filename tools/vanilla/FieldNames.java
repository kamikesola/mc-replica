import java.lang.reflect.*;

/**
 * v10.3：读静态字段的值，打印它的 toString()（tools/vanilla/gen-smelting.py 调用）。
 *
 * jar 是混淆过的：Items.LAVA_BUCKET 在字节码里叫 cxq.qz 这样的名字。启动原版（Bootstrap）以后读这个字段，
 * 拿到的物品 / 方块 / 标签对象的 toString() 就是它真正的名字：物品是 "lava_bucket"（或 "minecraft:lava_bucket"），
 * 方块是 "Block{minecraft:coal_block}"，标签是 "TagKey[minecraft:item / minecraft:logs]"。
 *
 * 参数：类名.字段名 ……；输出一行一个：类名.字段名 \t toString()
 */
public class FieldNames {
  public static void main(String[] args) throws Exception {
    // 和 BlockDump 一样：SharedConstants.tryDetectVersion()、Bootstrap.bootStrap()
    ab.a();
    akx.a();
    for (String a : args) {
      int dot = a.lastIndexOf('.');
      Class<?> c = Class.forName(a.substring(0, dot));
      Field f = c.getDeclaredField(a.substring(dot + 1));
      f.setAccessible(true);
      Object v = f.get(null);
      System.out.println(a + "\t" + v);
    }
  }
}
