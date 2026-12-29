const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./game-DQIkRVve.js","./storage-DlPMq_2W.js","./game-DrpY1A4a.css"])))=>i.map(i=>d[i]);
import{v as k,i as w,d as G,s as v,a as $,b as x}from"./storage-DlPMq_2W.js";(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const t of document.querySelectorAll('link[rel="modulepreload"]'))l(t);new MutationObserver(t=>{for(const r of t)if(r.type==="childList")for(const a of r.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&l(a)}).observe(document,{childList:!0,subtree:!0});function n(t){const r={};return t.integrity&&(r.integrity=t.integrity),t.referrerPolicy&&(r.referrerPolicy=t.referrerPolicy),t.crossOrigin==="use-credentials"?r.credentials="include":t.crossOrigin==="anonymous"?r.credentials="omit":r.credentials="same-origin",r}function l(t){if(t.ep)return;t.ep=!0;const r=n(t);fetch(t.href,r)}})();const j="modulepreload",R=function(o,e){return new URL(o,e).href},f={},P=function(e,n,l){let t=Promise.resolve();if(n&&n.length>0){let a=function(s){return Promise.all(s.map(i=>Promise.resolve(i).then(m=>({status:"fulfilled",value:m}),m=>({status:"rejected",reason:m}))))};const d=document.getElementsByTagName("link"),p=document.querySelector("meta[property=csp-nonce]"),c=p?.nonce||p?.getAttribute("nonce");t=a(n.map(s=>{if(s=R(s,l),s in f)return;f[s]=!0;const i=s.endsWith(".css"),m=i?'[rel="stylesheet"]':"";if(!!l)for(let b=d.length-1;b>=0;b--){const g=d[b];if(g.href===s&&(!i||g.rel==="stylesheet"))return}else if(document.querySelector(`link[href="${s}"]${m}`))return;const _=document.createElement("link");if(_.rel=i?"stylesheet":j,i||(_.as="script"),_.crossOrigin="",_.href=s,c&&_.setAttribute("nonce",c),document.head.appendChild(_),i)return new Promise((b,g)=>{_.addEventListener("load",b),_.addEventListener("error",()=>g(new Error(`Unable to preload CSS for ${s}`)))})}))}function r(a){const d=new Event("vite:preloadError",{cancelable:!0});if(d.payload=a,window.dispatchEvent(d),!d.defaultPrevented)throw a}return t.then(a=>{for(const d of a||[])d.status==="rejected"&&r(d.reason);return e().catch(r)})},z="garden",S="魔法花园",E="1.1.0",L="v16 的示例脚本 mod：种魔豆（随机刻长大）、挖豆丛自动补种、魔杖（让豆子长大、回血、打生物，挥一下叮的一声）、/garden 和 /grow 命令",B="main.js",M=[{id:"garden:bean_sprout",name:"魔豆芽",textures:"garden:bean_sprout",shape:"cross",hardness:0,item:!1},{id:"garden:bean_plant",name:"魔豆苗",textures:"garden:bean_plant",shape:"cross",hardness:0,item:!1},{id:"garden:bean_bush",name:"魔豆丛",textures:"garden:bean_bush",shape:"cross",hardness:0,light:7,item:!1}],O=[{id:"garden:magic_bean",name:"魔豆"},{id:"garden:wand",name:"魔杖",maxStack:1}],T={"garden:bean_sprout":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a"},rows:["................","................","................","................","................","................","................","................","................","................","....GG....GG....","...GggG..GggG...","....GggsgsgG....","......gssg......",".......ss.......",".......ss......."]},"garden:bean_plant":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0"},rows:["................","................","................","................","......GG........",".....GggG.......","......Gggs......",".......ss..GG...",".......ssGggG...","...GG..ssggG....","..GggG.ss.......","...Gggsss.......","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:bean_bush":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0",P:"#e0b0ff"},rows:["................","......GGG.......","....GGgpPgGG....","...GgggppggGG...","..GgpPgsggpPgG..","..GgppgsggppgG..","...Gggsssgggg...","..GGgpPsgpPgGG..",".GggggppsgppggG.",".Ggggggssgggg...","..GGgpPssgGG....","....ggppssg.....","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:magic_bean":{palette:{d:"#4b2370",p:"#9b59d0",P:"#e0b0ff",y:"#fff3a0"},rows:["................","..........y.....",".........yyy....","..........y.....",".....dddd.......","....dppPPd......","...dpppPPPd.....","...dppppPPd.....","..dpppppPPd.....","..dppppppPd.....","..dpppppppd.....","...dppppppd.....","...ddppppd......",".....dddd.......","................","................"]},"garden:wand":{palette:{b:"#5a3a1a",w:"#8b5a2b",y:"#ffd84a",Y:"#fff6c0"},rows:["................","...........y....","..........yYy...","........yyYYYyy.",".........yYYYy..","..........yYy...",".........wyyy...","........ww..y...",".......ww.......","......ww........",".....ww.........","....ww..........","...bw...........","..bb............","..b.............","................"]}},N={id:z,name:S,version:E,description:L,script:B,blocks:M,items:O,textures:T},W="rubies",H="红宝石",U="1.2.0",A="示例 mod：红宝石矿石（主世界地下生成）、红宝石块、会发光的红宝石灯、红宝石，合成和烧炼配方，还能用它酿勇气药水、当盔甲纹饰的材料，神龛的箱子里有一种新的纹饰。",q=[{id:"rubies:ruby_ore",name:"红宝石矿石",textures:"rubies:ruby_ore",hardness:3,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:deepslate_ruby_ore",name:"深层红宝石矿石",textures:"rubies:deepslate_ruby_ore",sound:"deepslate",hardness:4.5,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:ruby_block",name:"红宝石块",textures:"rubies:ruby_block",sound:"metal",redstone:7,sticky:"honey",hardness:5,resistance:6,requiresTool:!0},{id:"rubies:ruby_lamp",name:"红宝石灯",textures:"rubies:ruby_lamp",sound:"glass",hardness:.3,resistance:.3,push:"push_only",light:15}],C=[{id:"rubies:ruby",name:"红宝石"},{id:"rubies:facet_armor_trim_smithing_template",name:"棱面盔甲纹饰锻造模板"}],I=[{id:"rubies:courage",name:"勇气药水",color:"#e0304a",effects:[{id:"strength",duration:1800},{id:"resistance",duration:1800}]},{id:"rubies:strong_courage",name:"勇气药水 II",color:"#ff2038",effects:[{id:"strength",amplifier:1,duration:900},{id:"resistance",amplifier:1,duration:900}]}],Y=[{potion:"minecraft:awkward",ingredient:"rubies:ruby",result:"rubies:courage"},{potion:"rubies:courage",ingredient:"minecraft:glowstone_dust",result:"rubies:strong_courage"}],X={"rubies:ruby_ore":{base:"stone",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:deepslate_ruby_ore":{base:"deepslate",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:ruby_block":{palette:{d:"#5e0a12",m:"#a8182a",r:"#d02a3c",H:"#ff8a94"},rows:["dddddddddddddddd","dmmmmmmmmmmmmmmd","dmmmrrrmmmrrrmmd","dmmHHrmmmrrrmmmd","dmrHrmmmrrrmHmmd","dmrrmmmrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmrrrmmmrrrmmd","dmmrrrmmmrHHmmmd","dmrrrmmmrrHmmmmd","dmrrmmHrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmmmmmmmmmmmmd","dddddddddddddddd"]},"rubies:ruby_lamp":{palette:{g:"#8a6a1c",G:"#d9b23a",r:"#e0453a",o:"#ff7a4a",W:"#ffe0b0"},rows:["gggggggggggggggg","gGGGGGGGGGGGGGGg","gGorrrorrrorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorooooooorrGg","gGorroWWWWorrrGg","gGrrroWWWWorroGg","gGrrooWWWWororGg","gGroroWWWWoorrGg","gGorroooooorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorrrorrrorrGg","gGGGGGGGGGGGGGGg","gggggggggggggggg"]},"rubies:ruby":{palette:{d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["......dddd......",".....drrRRd.....","....drrRRRRd....","...drrrRRRRRd...","..drrrrRRRRRRd..","..drrrrrRRRRRd..","..ddrrrrrRRRdd..","...ddrrrrrRdd...","....ddrrrrdd....",".....ddrrdd.....","......dddd......",".......dd.......","................","................","................","................"]},"rubies:facet_armor_trim_smithing_template":{palette:{k:"#2a2226",s:"#5a4a50",g:"#8a6a1c",G:"#d9b23a",d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["................","..kkkkkkkkkkkk..","..kssssssssssk..","..ksssssrssssk..","..kssssrRrsssk..","..ksssrRrdrssk..","..kssrRrrddrsk..","..ksssrrrdrssk..","..kssssrdrsssk..","..ksssssrssssk..","..kssssssssssk..","..kgkgkgkgkgkk..","..kGGGGGGGGGGk..","..kgggggggggGk..","..kkkkkkkkkkkk..","................"]}},D={id:W,name:H,version:U,description:A,blocks:q,items:C,potions:I,brewing:Y,textures:X},F="minecraft:block",K=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean",functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:2,max:4},add:!1}]}]}],V={type:F,pools:K},J="minecraft:block",Q=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],Z={type:J,pools:Q},ee="minecraft:block",te=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],re={type:ee,pools:te},ne="minecraft:crafting_shapeless",se="misc",oe=["minecraft:wheat_seeds","minecraft:glowstone_dust"],ie={id:"garden:magic_bean",count:2},ae={type:ne,category:se,ingredients:oe,result:ie},ce="minecraft:crafting_shaped",me="equipment",de=[" G","S "],le={G:"minecraft:gold_ingot",S:"minecraft:stick"},_e={id:"garden:wand",count:1},ue={type:ce,category:me,pattern:de,key:le,result:_e},pe=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block","rubies:ruby_lamp"],be={values:pe},ge=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block"],fe={values:ge},ye=["rubies:ruby"],he={values:ye},ke="洞察",we="#minecraft:enchantable/mining",Ge=2,ve=3,$e={base:15,per_level_above_first:9},xe={base:65,per_level_above_first:9},je=4,Re=["mainhand"],Pe="minecraft:silk_touch",ze={"minecraft:block_experience":[{effect:{type:"minecraft:multiply",factor:{type:"minecraft:linear",base:2,per_level_above_first:1}}}]},Se={description:ke,supported_items:we,weight:Ge,max_level:ve,min_cost:$e,max_cost:xe,anvil_cost:je,slots:Re,exclusive_set:Pe,effects:ze},Ee="minecraft:block",Le=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:deepslate_ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],Be={type:Ee,pools:Le},Me="minecraft:block",Oe=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_block"}],conditions:[{condition:"minecraft:survives_explosion"}]}],Te={type:Me,pools:Oe},Ne="minecraft:block",We=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp"}],conditions:[{condition:"minecraft:survives_explosion"}]}],He={type:Ne,pools:We},Ue="minecraft:block",Ae=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],qe={type:Ue,pools:Ae},Ce="minecraft:chest",Ie=[{rolls:{type:"minecraft:uniform",min:2,max:4},bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby",weight:10,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:3},add:!1}]},{type:"minecraft:item",name:"minecraft:gold_ingot",weight:5,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:4},add:!1}]},{type:"minecraft:item",name:"minecraft:bread",weight:10,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:3},add:!1}]}]},{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp",weight:1},{type:"minecraft:item",name:"rubies:ruby_block",weight:1},{type:"minecraft:item",name:"minecraft:golden_apple",weight:1}]},{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:facet_armor_trim_smithing_template",weight:1},{type:"minecraft:empty",weight:1}]}],Ye={type:Ce,pools:Ie},Xe="minecraft:crafting_shaped",De="misc",Fe={"#":"minecraft:diamond",C:"rubies:ruby_block",S:"rubies:facet_armor_trim_smithing_template"},Ke=["#S#","#C#","###"],Ve={count:2,id:"rubies:facet_armor_trim_smithing_template"},Je={type:Xe,category:De,key:Fe,pattern:Ke,result:Ve},Qe="minecraft:smithing_trim",Ze="rubies:facet_armor_trim_smithing_template",et="#minecraft:trimmable_armor",tt="#minecraft:trim_materials",rt={type:Qe,template:Ze,base:et,addition:tt},nt="minecraft:crafting_shapeless",st="misc",ot=["rubies:ruby_block"],it={id:"rubies:ruby",count:9},at={type:nt,category:st,ingredients:ot,result:it},ct="minecraft:crafting_shaped",mt="building",dt=["###","###","###"],lt={"#":"rubies:ruby"},_t={id:"rubies:ruby_block",count:1},ut={type:ct,category:mt,pattern:dt,key:lt,result:_t},pt="minecraft:blasting",bt="misc",gt="rubies:deepslate_ruby_ore",ft={id:"rubies:ruby"},yt=1,ht=100,kt={type:pt,category:bt,ingredient:gt,result:ft,experience:yt,cookingtime:ht},wt="minecraft:blasting",Gt="misc",vt="rubies:ruby_ore",$t={id:"rubies:ruby"},xt=1,jt=100,Rt={type:wt,category:Gt,ingredient:vt,result:$t,experience:xt,cookingtime:jt},Pt="minecraft:smelting",zt="misc",St="rubies:deepslate_ruby_ore",Et={id:"rubies:ruby"},Lt=1,Bt=200,Mt={type:Pt,category:zt,ingredient:St,result:Et,experience:Lt,cookingtime:Bt},Ot="minecraft:smelting",Tt="misc",Nt="rubies:ruby_ore",Wt={id:"rubies:ruby"},Ht=1,Ut=200,At={type:Ot,category:Tt,ingredient:Nt,result:Wt,experience:Ht,cookingtime:Ut},qt="minecraft:crafting_shaped",Ct="redstone",It=[" R ","RGR"," R "],Yt={R:"rubies:ruby",G:"minecraft:glowstone"},Xt={id:"rubies:ruby_lamp",count:1},Dt={type:qt,category:Ct,pattern:It,key:Yt,result:Xt},Ft={1:{block:"jigsaw[orientation=north_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},2:{block:"jigsaw[orientation=east_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},3:{block:"jigsaw[orientation=south_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},4:{block:"jigsaw[orientation=west_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},"#":"stone_bricks",R:"rubies:ruby_block",L:"rubies:ruby_lamp",s:"stone_brick_slab[type=bottom]","^":"stone_brick_stairs[facing=south]",v:"stone_brick_stairs[facing=north]",">":"stone_brick_stairs[facing=west]","<":"stone_brick_stairs[facing=east]",C:{block:"chest[facing=south]",loot:"rubies:chests/shrine"}},Kt=[["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["####1####","#########","#########","#########","4#######2","#########","#########","#########","####3####"],[".........",".#^^^^^#.",".<#####>.",".<#####>.",".<#####>.",".<#####>.",".<#####>.",".#vvvvv#.","........."],[".........",".#.....#.",".........",".........","....R....",".........","....C....",".#.....#.","........."],[".........",".#.....#.",".........",".........","....L....",".........",".........",".#.....#.","........."],[".........",".#.....#.",".........",".........",".........",".........",".........",".#.....#.","........."],[".........",".LsssssL.",".s.....s.",".s.....s.",".s.....s.",".s.....s.",".s.....s.",".LsssssL.","........."],[".........",".........",".........",".........",".........",".........",".........",".........","........."]],Vt={key:Ft,layers:Kt},Jt={1:{block:"jigsaw[orientation=south_up]",name:"rubies:path",pool:"empty",final:"stone_bricks"},2:{block:"jigsaw[orientation=north_up]",name:"rubies:end",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},"#":"stone_bricks",L:"rubies:ruby_lamp",w:"stone_brick_wall[up=true]"},Qt=[["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["##2##"," ### "," ### "," ### ","#####"," #1# "],["w...w"," ... "," ... "," ... ","w...w"," ... "],[" ...L"," ... "," ... "," ... "," ... "," ... "]],Zt={key:Jt,layers:Qt},er="ruby",tr="rubies:ruby",rr={text:"红宝石质",color:"#d8283c"},nr={asset_name:er,ingredient:tr,description:rr},sr="rubies:facet",or="rubies:facet_armor_trim_smithing_template",ir={text:"棱面盔甲纹饰"},ar=!1,cr=["...++...","..+##+..",".+#..##.","+#....#-",".##..#-.","..##--..","...--..."],mr={asset_id:sr,template_item:or,description:ir,decal:ar,art:cr},dr="add_features",lr="#minecraft:is_overworld",_r=["rubies:ore_ruby"],ur="underground_ores",pr={type:dr,biomes:lr,features:_r,step:ur},br="minecraft:ore",gr={size:6,discard_chance_on_air_exposure:.3,targets:[{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:stone_ore_replaceables"},state:{Name:"rubies:ruby_ore"}},{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:deepslate_ore_replaceables"},state:{Name:"rubies:deepslate_ruby_ore"}}]},fr={type:br,config:gr},yr="rubies:ore_ruby",hr=[{type:"minecraft:count",count:6},{type:"minecraft:in_square"},{type:"minecraft:height_range",height:{type:"minecraft:trapezoid",min_inclusive:{absolute:-48},max_inclusive:{absolute:32}}},{type:"minecraft:biome"}],kr={feature:yr,placement:hr},wr=[{processor_type:"minecraft:rule",rules:[{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_bricks",probability:.2},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:cracked_stone_bricks"}},{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_bricks",probability:.25},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:mossy_stone_bricks"}},{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_brick_slab",probability:.3},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:air"}}]}],Gr={processors:wr},vr="minecraft:jigsaw",$r=["minecraft:plains","minecraft:sunflower_plains","minecraft:forest","minecraft:flower_forest","minecraft:birch_forest","minecraft:meadow","minecraft:savanna","minecraft:taiga","minecraft:snowy_plains","minecraft:desert"],xr="surface_structures",jr={},Rr="rubies:shrine/start",Pr=3,zr={absolute:-4},Sr="WORLD_SURFACE_WG",Er=40,Lr=!1,Br={type:vr,biomes:$r,step:xr,spawn_overrides:jr,start_pool:Rr,size:Pr,start_height:zr,project_start_to_heightmap:Sr,max_distance_from_center:Er,use_expansion_hack:Lr},Mr=[{structure:"rubies:shrine",weight:1}],Or={type:"minecraft:random_spread",spacing:20,separation:8,salt:738211},Tr={structures:Mr,placement:Or},Nr="minecraft:empty",Wr=[{weight:2,element:{element_type:"minecraft:single_pool_element",location:"rubies:shrine/path",projection:"rigid",processors:"rubies:old_stone"}},{weight:1,element:{element_type:"minecraft:empty_pool_element"}}],Hr={fallback:Nr,elements:Wr},Ur="minecraft:empty",Ar=[{weight:1,element:{element_type:"minecraft:single_pool_element",location:"rubies:shrine/altar",projection:"rigid",processors:"rubies:old_stone"}}],qr={fallback:Ur,elements:Ar},Cr={"wand.heal":{sounds:[{name:"block.amethyst_cluster.hit",type:"event",pitch:1.4},{name:"entity.experience_orb.pickup",type:"event",pitch:.8}]}},Ir=`// 魔法花园：v16 的示例脚本 mod。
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

// 豆丛周围 8 格（上下 2 格）不刷怪：不用插火把（v27）
mc.on('spawn', (e) => {
  const [x, y, z] = [e.x, e.y, e.z].map(Math.floor)
  for (let a = x - 8; a <= x + 8; a++)
    for (let b = y - 2; b <= y + 2; b++) for (let c = z - 8; c <= z + 8; c++) if (mc.world.getBlock(a, b, c)?.id === BUSH) return e.cancel()
})

// 治疗药水（喷溅的、滞留的都行）砸在豆芽旁边：周围 2 格的豆芽、豆苗长一级（v26）
mc.on('splash', (e) => {
  if (!/^minecraft:(strong_)?healing$/.test(e.item.potion)) return
  const [x, y, z] = [e.x, e.y, e.z].map(Math.floor)
  for (let a = x - 2; a <= x + 2; a++)
    for (let b = y - 1; b <= y + 1; b++)
      for (let c = z - 2; c <= z + 2; c++) {
        const next = NEXT[mc.world.getBlock(a, b, c)?.id]
        if (next) mc.world.setBlock(a, b, c, next)
      }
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
  // 自己的声音：assets/garden/sounds.json（v37）
  mc.world.playSound('garden:wand.heal', mc.player.x, mc.player.y, mc.player.z, { source: 'players' })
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

// 要塞里的地狱疣种在灵魂沙上，魔豆不挑：/fort 问问最近的要塞在哪（v29，要算一会儿，所以是 async）
mc.command(
  'fort',
  async () => {
    const r = await mc.world.findStructure('fortress', mc.player.x, mc.player.z)
    return r ? \`最近的下界要塞在 x \${r.x}、z \${r.z}\` : '这个维度没有要塞，去下界找'
  },
  { description: '最近的下界要塞在哪' }
)

// 不小心惹了一群僵尸猪灵：/sorry 让 40 格以内的都消气（v30）
mc.command(
  'sorry',
  () => {
    const mad = mc.world.getMobs(mc.player.x, mc.player.y, mc.player.z, 40).filter((m) => m.type === 'minecraft:zombified_piglin' && m.hunting)
    mad.forEach((m) => m.calm())
    return mad.length ? \`\${mad.length} 只僵尸猪灵消气了\` : '附近没有在生气的'
  },
  { description: '让附近的僵尸猪灵消气' }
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
`,Yr=Object.assign({"/mods/garden/mod.json":N,"/mods/rubies/mod.json":D}),Xr=Object.assign({"/mods/garden/data/garden/loot_table/blocks/bean_bush.json":V,"/mods/garden/data/garden/loot_table/blocks/bean_plant.json":Z,"/mods/garden/data/garden/loot_table/blocks/bean_sprout.json":re,"/mods/garden/data/garden/recipe/magic_bean.json":ae,"/mods/garden/data/garden/recipe/wand.json":ue,"/mods/rubies/data/minecraft/tags/block/mineable/pickaxe.json":be,"/mods/rubies/data/minecraft/tags/block/needs_iron_tool.json":fe,"/mods/rubies/data/minecraft/tags/item/trim_materials.json":he,"/mods/rubies/data/rubies/enchantment/insight.json":Se,"/mods/rubies/data/rubies/loot_table/blocks/deepslate_ruby_ore.json":Be,"/mods/rubies/data/rubies/loot_table/blocks/ruby_block.json":Te,"/mods/rubies/data/rubies/loot_table/blocks/ruby_lamp.json":He,"/mods/rubies/data/rubies/loot_table/blocks/ruby_ore.json":qe,"/mods/rubies/data/rubies/loot_table/chests/shrine.json":Ye,"/mods/rubies/data/rubies/recipe/facet_armor_trim_smithing_template.json":Je,"/mods/rubies/data/rubies/recipe/facet_armor_trim_smithing_template_smithing_trim.json":rt,"/mods/rubies/data/rubies/recipe/ruby.json":at,"/mods/rubies/data/rubies/recipe/ruby_block.json":ut,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_deepslate_ruby_ore.json":kt,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_ruby_ore.json":Rt,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_deepslate_ruby_ore.json":Mt,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_ruby_ore.json":At,"/mods/rubies/data/rubies/recipe/ruby_lamp.json":Dt,"/mods/rubies/data/rubies/structure/shrine/altar.json":Vt,"/mods/rubies/data/rubies/structure/shrine/path.json":Zt,"/mods/rubies/data/rubies/trim_material/ruby.json":nr,"/mods/rubies/data/rubies/trim_pattern/facet.json":mr,"/mods/rubies/data/rubies/worldgen/biome_modifier/add_ruby_ore.json":pr,"/mods/rubies/data/rubies/worldgen/configured_feature/ore_ruby.json":fr,"/mods/rubies/data/rubies/worldgen/placed_feature/ore_ruby.json":kr,"/mods/rubies/data/rubies/worldgen/processor_list/old_stone.json":Gr,"/mods/rubies/data/rubies/worldgen/structure/shrine.json":Br,"/mods/rubies/data/rubies/worldgen/structure_set/shrines.json":Tr,"/mods/rubies/data/rubies/worldgen/template_pool/shrine/paths.json":Hr,"/mods/rubies/data/rubies/worldgen/template_pool/shrine/start.json":qr}),Dr={...Object.assign({"/mods/garden/assets/garden/sounds.json":Cr}),...Object.assign({})},Fr=Object.assign({"/mods/garden/main.js":Ir});function Kr(){return Object.entries(Yr).sort(([o],[e])=>o<e?-1:1).map(([o,e])=>{const n=o.slice(0,-8),l=Object.fromEntries(Object.entries({...Xr,...Dr}).flatMap(([r,a])=>r.startsWith(n)?[[r.slice(n.length),a]]:[])),t=e.script===void 0?void 0:Fr[n+e.script];if(e.script!==void 0&&t===void 0)throw new Error(`mod ${e.id}：mod.json 里写了 script: ${e.script}，但文件夹里没有这个文件`);return t===void 0?{manifest:e,files:l}:{manifest:e,files:l,script:t}})}function Vr(o,e,n,l){const t=l===null?null:new Set(l.split(",").map(c=>c.trim()).filter(Boolean)),r=new Map,a=(c,s,i)=>{const m=c.manifest,u=String(m?.id??i??"?"),_=s==="installed"&&r.get(u)?.entry.source==="bundled";r.set(u,{pkg:c,entry:{id:u,name:String(m?.name??u),version:String(m?.version??""),description:String(m?.description??""),source:s,...i?{file:i}:{},enabled:!n.has(u),loaded:!1,..._?{overrides:_}:{},...c.script!==void 0?{script:!0}:{}}})};for(const c of o)a(c,"bundled");for(const c of e)a(c.pkg,"installed",c.file);const d=[],p=[];for(const[c,{pkg:s,entry:i}]of[...r].sort(([m],[u])=>m<u?-1:1))if(p.push(i),!(!i.enabled||t&&!t.has(c)))try{k(s.manifest),d.push(s),i.loaded=!0}catch(m){i.error=m.message}return{mods:d,catalog:p}}let y=[];try{y=await w()}catch(o){console.warn("读不了装的 mod（IndexedDB 不可用？）",o)}const{mods:h,catalog:Jr}=Vr(Kr(),y,G(),new URLSearchParams(location.search).get("mods"));v(h);x(Jr);try{await P(()=>import("./game-DQIkRVve.js"),__vite__mapDeps([0,1,2]),import.meta.url)}catch(o){console.error(o),Qr(o,h.map(e=>e.manifest.id))}function Qr(o,e){const n=document.createElement("div");n.id="bootError",n.style.cssText="position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#eee;font-family:sans-serif",n.innerHTML=`<div style="max-width:640px;padding:24px;background:#222;border-radius:8px"><h1>游戏没能启动</h1><pre style="white-space:pre-wrap;color:#f88"></pre>
    <p>${e.length?`加载了 ${e.length} 个 mod（${e.join("、")}），可能是其中某个有问题。`:"没有加载 mod。"}</p>
    ${e.length?'<button style="padding:8px 16px;font-size:16px">关掉所有 mod 并重新加载</button>':""}</div>`,n.querySelector("pre").textContent=o.message,n.querySelector("button")?.addEventListener("click",()=>{$(e),location.reload()}),document.body.append(n)}
//# sourceMappingURL=index-CblScArC.js.map
