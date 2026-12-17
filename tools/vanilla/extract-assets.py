#!/usr/bin/env python3
"""
v7.1：从你自己的 1.21.4 客户端 jar 里拷出方块模型和纹理，放进 resourcepacks/vanilla/（不进 git）。

    python3 tools/vanilla/extract-assets.py <客户端 jar> [输出目录，默认 resourcepacks/vanilla]

客户端 jar 在 .minecraft/versions/1.21.4/1.21.4.jar（就是一个 zip）。只拷六个目录：
    assets/minecraft/blockstates/      方块状态 → 模型
    assets/minecraft/models/block/     方块模型
    assets/minecraft/textures/block/   方块纹理（.png，动画纹理的 .mcmeta 不需要）
    assets/minecraft/items/            物品 → 模型（v10，物品图标）
    assets/minecraft/models/item/      物品模型（v10）
    assets/minecraft/textures/item/    物品纹理（v10）
没有 Python 的话，用解压软件手动拷这六个目录也一样（保持 assets/minecraft/... 的目录结构）。
v10 起还会把 data/minecraft/loot_table/blocks/ 拷进 datapacks/vanilla/loot_table/blocks/（生存模式挖方块掉什么）；
v11 起还拷动物的贴图（textures/entity/ 下猪、牛、羊、鸡的）和生物、剪羊毛的战利品表（loot_table/entities/、shearing/）。
v11.1 起还拷怪物的贴图（僵尸、骷髅、苦力怕、蜘蛛和它的眼睛）和箭的贴图（textures/entity/projectiles/arrow.png）。
"""
import sys
import zipfile
from pathlib import Path

PREFIXES = ('assets/minecraft/blockstates/', 'assets/minecraft/models/block/', 'assets/minecraft/textures/block/',
            # v10：物品图标
            'assets/minecraft/items/', 'assets/minecraft/models/item/', 'assets/minecraft/textures/item/',
            # v11：动物的贴图（只要做了的四种）
            'assets/minecraft/textures/entity/pig/', 'assets/minecraft/textures/entity/cow/', 'assets/minecraft/textures/entity/sheep/',
            'assets/minecraft/textures/entity/chicken.png',
            # v11.1：怪物和箭
            'assets/minecraft/textures/entity/zombie/zombie.png', 'assets/minecraft/textures/entity/skeleton/skeleton.png',
            'assets/minecraft/textures/entity/creeper/creeper.png', 'assets/minecraft/textures/entity/spider/spider.png',
            'assets/minecraft/textures/entity/spider_eyes.png', 'assets/minecraft/textures/entity/projectiles/arrow.png')


def main() -> None:
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(1)
    jar = Path(sys.argv[1])
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(__file__).resolve().parents[2] / 'resourcepacks' / 'vanilla'
    n = 0
    with zipfile.ZipFile(jar) as z:
        for name in z.namelist():
            if not name.startswith(PREFIXES) or name.endswith('/') or name.endswith('.mcmeta'):
                continue
            target = out / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(z.read(name))
            n += 1
    print(f'拷出 {n} 个文件 → {out}')
    # v10：顺便把方块的战利品表拷进 datapacks/vanilla/loot_table/blocks/（客户端 jar 里也有 data/）
    # v11：还有生物的（entities/）和剪羊毛的（shearing/），保留子目录（entities/sheep/white.json）
    loot = Path(__file__).resolve().parents[2] / 'datapacks' / 'vanilla' / 'loot_table'
    k = 0
    with zipfile.ZipFile(jar) as z:
        for name in z.namelist():
            for d in ('blocks/', 'entities/', 'shearing/'):
                if name.startswith('data/minecraft/loot_table/' + d) and name.endswith('.json'):
                    target = loot / name[len('data/minecraft/loot_table/'):]
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(z.read(name))
                    k += 1
    print(f'战利品表 {k} 个 → {loot}')


if __name__ == '__main__':
    main()
