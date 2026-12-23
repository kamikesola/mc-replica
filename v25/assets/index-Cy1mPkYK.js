const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./game-H3iJTjrR.js","./storage-BskBeq5I.js","./game-C_vtN1tI.css"])))=>i.map(i=>d[i]);
import{v as G,i as v,d as w,s as k,a as $,b as x}from"./storage-BskBeq5I.js";(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const r of document.querySelectorAll('link[rel="modulepreload"]'))l(r);new MutationObserver(r=>{for(const t of r)if(t.type==="childList")for(const a of t.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&l(a)}).observe(document,{childList:!0,subtree:!0});function n(r){const t={};return r.integrity&&(t.integrity=r.integrity),r.referrerPolicy&&(t.referrerPolicy=r.referrerPolicy),r.crossOrigin==="use-credentials"?t.credentials="include":r.crossOrigin==="anonymous"?t.credentials="omit":t.credentials="same-origin",t}function l(r){if(r.ep)return;r.ep=!0;const t=n(r);fetch(r.href,t)}})();const R="modulepreload",j=function(s,e){return new URL(s,e).href},f={},P=function(e,n,l){let r=Promise.resolve();if(n&&n.length>0){let a=function(o){return Promise.all(o.map(i=>Promise.resolve(i).then(d=>({status:"fulfilled",value:d}),d=>({status:"rejected",reason:d}))))};const m=document.getElementsByTagName("link"),p=document.querySelector("meta[property=csp-nonce]"),c=p?.nonce||p?.getAttribute("nonce");r=a(n.map(o=>{if(o=j(o,l),o in f)return;f[o]=!0;const i=o.endsWith(".css"),d=i?'[rel="stylesheet"]':"";if(!!l)for(let b=m.length-1;b>=0;b--){const _=m[b];if(_.href===o&&(!i||_.rel==="stylesheet"))return}else if(document.querySelector(`link[href="${o}"]${d}`))return;const u=document.createElement("link");if(u.rel=i?"stylesheet":R,i||(u.as="script"),u.crossOrigin="",u.href=o,c&&u.setAttribute("nonce",c),document.head.appendChild(u),i)return new Promise((b,_)=>{u.addEventListener("load",b),u.addEventListener("error",()=>_(new Error(`Unable to preload CSS for ${o}`)))})}))}function t(a){const m=new Event("vite:preloadError",{cancelable:!0});if(m.payload=a,window.dispatchEvent(m),!m.defaultPrevented)throw a}return r.then(a=>{for(const m of a||[])m.status==="rejected"&&t(m.reason);return e().catch(t)})},S="garden",E="魔法花园",B="1.0.0",z="v16 的示例脚本 mod：种魔豆（随机刻长大）、挖豆丛自动补种、魔杖（让豆子长大、回血、打生物）、/garden 和 /grow 命令",M="main.js",O=[{id:"garden:bean_sprout",name:"魔豆芽",textures:"garden:bean_sprout",shape:"cross",hardness:0,item:!1},{id:"garden:bean_plant",name:"魔豆苗",textures:"garden:bean_plant",shape:"cross",hardness:0,item:!1},{id:"garden:bean_bush",name:"魔豆丛",textures:"garden:bean_bush",shape:"cross",hardness:0,light:7,item:!1}],T=[{id:"garden:magic_bean",name:"魔豆"},{id:"garden:wand",name:"魔杖",maxStack:1}],W={"garden:bean_sprout":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a"},rows:["................","................","................","................","................","................","................","................","................","................","....GG....GG....","...GggG..GggG...","....GggsgsgG....","......gssg......",".......ss.......",".......ss......."]},"garden:bean_plant":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0"},rows:["................","................","................","................","......GG........",".....GggG.......","......Gggs......",".......ss..GG...",".......ssGggG...","...GG..ssggG....","..GggG.ss.......","...Gggsss.......","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:bean_bush":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0",P:"#e0b0ff"},rows:["................","......GGG.......","....GGgpPgGG....","...GgggppggGG...","..GgpPgsggpPgG..","..GgppgsggppgG..","...Gggsssgggg...","..GGgpPsgpPgGG..",".GggggppsgppggG.",".Ggggggssgggg...","..GGgpPssgGG....","....ggppssg.....","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:magic_bean":{palette:{d:"#4b2370",p:"#9b59d0",P:"#e0b0ff",y:"#fff3a0"},rows:["................","..........y.....",".........yyy....","..........y.....",".....dddd.......","....dppPPd......","...dpppPPPd.....","...dppppPPd.....","..dpppppPPd.....","..dppppppPd.....","..dpppppppd.....","...dppppppd.....","...ddppppd......",".....dddd.......","................","................"]},"garden:wand":{palette:{b:"#5a3a1a",w:"#8b5a2b",y:"#ffd84a",Y:"#fff6c0"},rows:["................","...........y....","..........yYy...","........yyYYYyy.",".........yYYYy..","..........yYy...",".........wyyy...","........ww..y...",".......ww.......","......ww........",".....ww.........","....ww..........","...bw...........","..bb............","..b.............","................"]}},L={id:S,name:E,version:B,description:z,script:M,blocks:O,items:T,textures:W},N="rubies",H="红宝石",U="1.0.0",q="示例 mod：红宝石矿石（主世界地下生成）、红宝石块、会发光的红宝石灯、红宝石，以及合成和烧炼配方。",A=[{id:"rubies:ruby_ore",name:"红宝石矿石",textures:"rubies:ruby_ore",hardness:3,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:deepslate_ruby_ore",name:"深层红宝石矿石",textures:"rubies:deepslate_ruby_ore",hardness:4.5,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:ruby_block",name:"红宝石块",textures:"rubies:ruby_block",redstone:7,sticky:"honey",hardness:5,resistance:6,requiresTool:!0},{id:"rubies:ruby_lamp",name:"红宝石灯",textures:"rubies:ruby_lamp",hardness:.3,resistance:.3,push:"push_only",light:15}],Y=[{id:"rubies:ruby",name:"红宝石"}],I={"rubies:ruby_ore":{base:"stone",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:deepslate_ruby_ore":{base:"deepslate",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:ruby_block":{palette:{d:"#5e0a12",m:"#a8182a",r:"#d02a3c",H:"#ff8a94"},rows:["dddddddddddddddd","dmmmmmmmmmmmmmmd","dmmmrrrmmmrrrmmd","dmmHHrmmmrrrmmmd","dmrHrmmmrrrmHmmd","dmrrmmmrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmrrrmmmrrrmmd","dmmrrrmmmrHHmmmd","dmrrrmmmrrHmmmmd","dmrrmmHrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmmmmmmmmmmmmd","dddddddddddddddd"]},"rubies:ruby_lamp":{palette:{g:"#8a6a1c",G:"#d9b23a",r:"#e0453a",o:"#ff7a4a",W:"#ffe0b0"},rows:["gggggggggggggggg","gGGGGGGGGGGGGGGg","gGorrrorrrorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorooooooorrGg","gGorroWWWWorrrGg","gGrrroWWWWorroGg","gGrrooWWWWororGg","gGroroWWWWoorrGg","gGorroooooorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorrrorrrorrGg","gGGGGGGGGGGGGGGg","gggggggggggggggg"]},"rubies:ruby":{palette:{d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["......dddd......",".....drrRRd.....","....drrRRRRd....","...drrrRRRRRd...","..drrrrRRRRRRd..","..drrrrrRRRRRd..","..ddrrrrrRRRdd..","...ddrrrrrRdd...","....ddrrrrdd....",".....ddrrdd.....","......dddd......",".......dd.......","................","................","................","................"]}},C={id:N,name:H,version:U,description:q,blocks:A,items:Y,textures:I},X="minecraft:block",D=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean",functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:2,max:4},add:!1}]}]}],F={type:X,pools:D},K="minecraft:block",V=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],J={type:K,pools:V},Q="minecraft:block",Z=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],ee={type:Q,pools:Z},re="minecraft:crafting_shapeless",te="misc",ne=["minecraft:wheat_seeds","minecraft:glowstone_dust"],oe={id:"garden:magic_bean",count:2},se={type:re,category:te,ingredients:ne,result:oe},ie="minecraft:crafting_shaped",ae="equipment",ce=[" G","S "],de={G:"minecraft:gold_ingot",S:"minecraft:stick"},me={id:"garden:wand",count:1},le={type:ie,category:ae,pattern:ce,key:de,result:me},ue=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block","rubies:ruby_lamp"],ge={values:ue},pe=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block"],be={values:pe},_e="洞察",fe="#minecraft:enchantable/mining",ye=2,he=3,Ge={base:15,per_level_above_first:9},ve={base:65,per_level_above_first:9},we=4,ke=["mainhand"],$e="minecraft:silk_touch",xe={"minecraft:block_experience":[{effect:{type:"minecraft:multiply",factor:{type:"minecraft:linear",base:2,per_level_above_first:1}}}]},Re={description:_e,supported_items:fe,weight:ye,max_level:he,min_cost:Ge,max_cost:ve,anvil_cost:we,slots:ke,exclusive_set:$e,effects:xe},je="minecraft:block",Pe=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:deepslate_ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],Se={type:je,pools:Pe},Ee="minecraft:block",Be=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_block"}],conditions:[{condition:"minecraft:survives_explosion"}]}],ze={type:Ee,pools:Be},Me="minecraft:block",Oe=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp"}],conditions:[{condition:"minecraft:survives_explosion"}]}],Te={type:Me,pools:Oe},We="minecraft:block",Le=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],Ne={type:We,pools:Le},He="minecraft:crafting_shapeless",Ue="misc",qe=["rubies:ruby_block"],Ae={id:"rubies:ruby",count:9},Ye={type:He,category:Ue,ingredients:qe,result:Ae},Ie="minecraft:crafting_shaped",Ce="building",Xe=["###","###","###"],De={"#":"rubies:ruby"},Fe={id:"rubies:ruby_block",count:1},Ke={type:Ie,category:Ce,pattern:Xe,key:De,result:Fe},Ve="minecraft:blasting",Je="misc",Qe="rubies:deepslate_ruby_ore",Ze={id:"rubies:ruby"},er=1,rr=100,tr={type:Ve,category:Je,ingredient:Qe,result:Ze,experience:er,cookingtime:rr},nr="minecraft:blasting",or="misc",sr="rubies:ruby_ore",ir={id:"rubies:ruby"},ar=1,cr=100,dr={type:nr,category:or,ingredient:sr,result:ir,experience:ar,cookingtime:cr},mr="minecraft:smelting",lr="misc",ur="rubies:deepslate_ruby_ore",gr={id:"rubies:ruby"},pr=1,br=200,_r={type:mr,category:lr,ingredient:ur,result:gr,experience:pr,cookingtime:br},fr="minecraft:smelting",yr="misc",hr="rubies:ruby_ore",Gr={id:"rubies:ruby"},vr=1,wr=200,kr={type:fr,category:yr,ingredient:hr,result:Gr,experience:vr,cookingtime:wr},$r="minecraft:crafting_shaped",xr="redstone",Rr=[" R ","RGR"," R "],jr={R:"rubies:ruby",G:"minecraft:glowstone"},Pr={id:"rubies:ruby_lamp",count:1},Sr={type:$r,category:xr,pattern:Rr,key:jr,result:Pr},Er="add_features",Br="#minecraft:is_overworld",zr=["rubies:ore_ruby"],Mr="underground_ores",Or={type:Er,biomes:Br,features:zr,step:Mr},Tr="minecraft:ore",Wr={size:6,discard_chance_on_air_exposure:.3,targets:[{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:stone_ore_replaceables"},state:{Name:"rubies:ruby_ore"}},{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:deepslate_ore_replaceables"},state:{Name:"rubies:deepslate_ruby_ore"}}]},Lr={type:Tr,config:Wr},Nr="rubies:ore_ruby",Hr=[{type:"minecraft:count",count:6},{type:"minecraft:in_square"},{type:"minecraft:height_range",height:{type:"minecraft:trapezoid",min_inclusive:{absolute:-48},max_inclusive:{absolute:32}}},{type:"minecraft:biome"}],Ur={feature:Nr,placement:Hr},qr=`// 魔法花园：v16 的示例脚本 mod。
// 方块、物品、纹理、配方、战利品表在 mod.json 和 data/ 里（和 v14 一样），这个文件只管“行为”。
// mc 对象的说明见 mods/README.md。

const SPROUT = 'garden:bean_sprout'
const PLANT = 'garden:bean_plant'
const BUSH = 'garden:bean_bush'
/** 每一级长成什么 */
const NEXT = { [SPROUT]: PLANT, [PLANT]: BUSH }
/** 能种魔豆的方块 */
const SOIL = ['minecraft:grass_block', 'minecraft:dirt', 'minecraft:farmland', 'minecraft:podzol', 'minecraft:rooted_dirt', 'minecraft:moss_block']

// ---------------------------------------------------------------- 方块事件

mc.on('useBlock', (e) => {
  const item = e.item?.id
  // 拿着魔豆右键泥土、草方块的顶面：上面是空气就种一棵豆芽
  if (item === 'garden:magic_bean' && e.face === 'up' && SOIL.includes(e.block.id)) {
    if (mc.world.getBlock(e.x, e.y + 1, e.z)?.id === 'minecraft:air') {
      mc.world.setBlock(e.x, e.y + 1, e.z, SPROUT)
      mc.player.consumeHeld(1)
    }
    e.cancel()
    return
  }
  // 拿着魔杖右键豆芽、豆苗：马上长一级
  if (item === 'garden:wand' && NEXT[e.block.id]) {
    mc.world.setBlock(e.x, e.y, e.z, NEXT[e.block.id])
    e.cancel()
  }
})

// 随机刻：豆芽 → 豆苗 → 豆丛。每次被挑中有 1/3 的机会长一级
// （默认随机刻速度下，一格平均 68 秒被挑中一次，长满大约 7 分钟；/gamerule randomTickSpeed 100 可以快很多）
// 淋着雨的话每次都长（v20）
for (const [from, to] of Object.entries(NEXT)) {
  mc.onRandomTick(from, (e) => {
    if (mc.world.isRainingAt(e.x, e.y, e.z) || Math.random() < 1 / 3) mc.world.setBlock(e.x, e.y, e.z, to)
  })
}

// 挖豆丛：自动补种——掉 2~4 颗魔豆，原地留一棵豆芽。按住 Shift 挖就是普通地挖掉（走战利品表）
mc.on('breakBlock', (e) => {
  if (e.block.id !== BUSH || mc.player.sneaking) return
  e.cancel()
  if (mc.player.mode === 'survival') mc.world.dropItem(e.x, e.y, e.z, 'garden:magic_bean', 2 + Math.floor(Math.random() * 3))
  mc.world.setBlock(e.x, e.y, e.z, SPROUT)
})

// ---------------------------------------------------------------- 物品事件

// 魔杖对着空气右键：回 2 颗心，冷却 2 秒
let cooldown = 0
mc.on('useItem', (e) => {
  if (e.item?.id !== 'garden:wand') return
  e.cancel()
  if (cooldown > 0) {
    mc.player.actionBar(\`魔杖还要 \${Math.ceil(cooldown / 20)} 秒才能再用\`)
    return
  }
  mc.player.heal(4)
  cooldown = 40
  mc.player.actionBar('魔杖：回了 2 颗心')
})

// 魔杖打生物：不管冷却，伤害都是 6
mc.on('attack', (e) => {
  if (e.item?.id === 'garden:wand') e.damage = 6
})

// 吃面包有 1/5 的机会吃出一颗魔豆
mc.on('eat', (e) => {
  if (e.item.id === 'minecraft:bread' && Math.random() < 0.2) {
    mc.player.give('garden:magic_bean')
    mc.player.message('面包里吃出了一颗魔豆！')
  }
})

// ---------------------------------------------------------------- 每 tick、命令

mc.on('tick', () => {
  if (cooldown > 0) cooldown--
})

// 雷暴来了提醒一声（v20）
mc.on('weather', (e) => {
  if (e.weather === 'thunder') mc.player.actionBar('打雷了，魔豆长得正欢，人还是先进屋吧')
})

mc.command(
  'garden',
  () => {
    mc.player.give('garden:magic_bean', 16)
    mc.player.give('garden:wand')
    return '给了 16 颗魔豆和一根魔杖'
  },
  { description: '领一套种魔豆的东西' }
)

mc.command(
  'grow',
  (args) => {
    const r = args[0] === undefined ? 8 : Number(args[0])
    if (!(r >= 1 && r <= 32)) return '用法：/grow [半径 1~32]'
    const px = Math.floor(mc.player.x)
    const py = Math.floor(mc.player.y)
    const pz = Math.floor(mc.player.z)
    let n = 0
    for (let x = px - r; x <= px + r; x++)
      for (let y = py - 4; y <= py + 4; y++)
        for (let z = pz - r; z <= pz + r; z++) {
          const b = mc.world.getBlock(x, y, z)
          if (b && NEXT[b.id]) {
            mc.world.setBlock(x, y, z, BUSH)
            n++
          }
        }
    return \`周围 \${r} 格里长大了 \${n} 棵魔豆\`
  },
  { usage: '[半径]', description: '周围的魔豆一下子长成豆丛' }
)
`,Ar=Object.assign({"/mods/garden/mod.json":L,"/mods/rubies/mod.json":C}),Yr=Object.assign({"/mods/garden/data/garden/loot_table/blocks/bean_bush.json":F,"/mods/garden/data/garden/loot_table/blocks/bean_plant.json":J,"/mods/garden/data/garden/loot_table/blocks/bean_sprout.json":ee,"/mods/garden/data/garden/recipe/magic_bean.json":se,"/mods/garden/data/garden/recipe/wand.json":le,"/mods/rubies/data/minecraft/tags/block/mineable/pickaxe.json":ge,"/mods/rubies/data/minecraft/tags/block/needs_iron_tool.json":be,"/mods/rubies/data/rubies/enchantment/insight.json":Re,"/mods/rubies/data/rubies/loot_table/blocks/deepslate_ruby_ore.json":Se,"/mods/rubies/data/rubies/loot_table/blocks/ruby_block.json":ze,"/mods/rubies/data/rubies/loot_table/blocks/ruby_lamp.json":Te,"/mods/rubies/data/rubies/loot_table/blocks/ruby_ore.json":Ne,"/mods/rubies/data/rubies/recipe/ruby.json":Ye,"/mods/rubies/data/rubies/recipe/ruby_block.json":Ke,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_deepslate_ruby_ore.json":tr,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_ruby_ore.json":dr,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_deepslate_ruby_ore.json":_r,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_ruby_ore.json":kr,"/mods/rubies/data/rubies/recipe/ruby_lamp.json":Sr,"/mods/rubies/data/rubies/worldgen/biome_modifier/add_ruby_ore.json":Or,"/mods/rubies/data/rubies/worldgen/configured_feature/ore_ruby.json":Lr,"/mods/rubies/data/rubies/worldgen/placed_feature/ore_ruby.json":Ur}),Ir=Object.assign({"/mods/garden/main.js":qr});function Cr(){return Object.entries(Ar).sort(([s],[e])=>s<e?-1:1).map(([s,e])=>{const n=s.slice(0,-8),l=Object.fromEntries(Object.entries(Yr).flatMap(([t,a])=>t.startsWith(n)?[[t.slice(n.length),a]]:[])),r=e.script===void 0?void 0:Ir[n+e.script];if(e.script!==void 0&&r===void 0)throw new Error(`mod ${e.id}：mod.json 里写了 script: ${e.script}，但文件夹里没有这个文件`);return r===void 0?{manifest:e,files:l}:{manifest:e,files:l,script:r}})}function Xr(s,e,n,l){const r=l===null?null:new Set(l.split(",").map(c=>c.trim()).filter(Boolean)),t=new Map,a=(c,o,i)=>{const d=c.manifest,g=String(d?.id??i??"?"),u=o==="installed"&&t.get(g)?.entry.source==="bundled";t.set(g,{pkg:c,entry:{id:g,name:String(d?.name??g),version:String(d?.version??""),description:String(d?.description??""),source:o,...i?{file:i}:{},enabled:!n.has(g),loaded:!1,...u?{overrides:u}:{},...c.script!==void 0?{script:!0}:{}}})};for(const c of s)a(c,"bundled");for(const c of e)a(c.pkg,"installed",c.file);const m=[],p=[];for(const[c,{pkg:o,entry:i}]of[...t].sort(([d],[g])=>d<g?-1:1))if(p.push(i),!(!i.enabled||r&&!r.has(c)))try{G(o.manifest),m.push(o),i.loaded=!0}catch(d){i.error=d.message}return{mods:m,catalog:p}}let y=[];try{y=await v()}catch(s){console.warn("读不了装的 mod（IndexedDB 不可用？）",s)}const{mods:h,catalog:Dr}=Xr(Cr(),y,w(),new URLSearchParams(location.search).get("mods"));k(h);x(Dr);try{await P(()=>import("./game-H3iJTjrR.js"),__vite__mapDeps([0,1,2]),import.meta.url)}catch(s){console.error(s),Fr(s,h.map(e=>e.manifest.id))}function Fr(s,e){const n=document.createElement("div");n.id="bootError",n.style.cssText="position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#eee;font-family:sans-serif",n.innerHTML=`<div style="max-width:640px;padding:24px;background:#222;border-radius:8px"><h1>游戏没能启动</h1><pre style="white-space:pre-wrap;color:#f88"></pre>
    <p>${e.length?`加载了 ${e.length} 个 mod（${e.join("、")}），可能是其中某个有问题。`:"没有加载 mod。"}</p>
    ${e.length?'<button style="padding:8px 16px;font-size:16px">关掉所有 mod 并重新加载</button>':""}</div>`,n.querySelector("pre").textContent=s.message,n.querySelector("button")?.addEventListener("click",()=>{$(e),location.reload()}),document.body.append(n)}
//# sourceMappingURL=index-Cy1mPkYK.js.map
