const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./game-CMuHST08.js","./storage-sqbM0XZ9.js","./game-rq-lFwTP.css"])))=>i.map(i=>d[i]);
import{v as k,i as v,d as w,s as G,a as $,b as x}from"./storage-sqbM0XZ9.js";(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const t of document.querySelectorAll('link[rel="modulepreload"]'))l(t);new MutationObserver(t=>{for(const r of t)if(r.type==="childList")for(const a of r.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&l(a)}).observe(document,{childList:!0,subtree:!0});function n(t){const r={};return t.integrity&&(r.integrity=t.integrity),t.referrerPolicy&&(r.referrerPolicy=t.referrerPolicy),t.crossOrigin==="use-credentials"?r.credentials="include":t.crossOrigin==="anonymous"?r.credentials="omit":r.credentials="same-origin",r}function l(t){if(t.ep)return;t.ep=!0;const r=n(t);fetch(t.href,r)}})();const j="modulepreload",R=function(o,e){return new URL(o,e).href},f={},z=function(e,n,l){let t=Promise.resolve();if(n&&n.length>0){let a=function(s){return Promise.all(s.map(i=>Promise.resolve(i).then(m=>({status:"fulfilled",value:m}),m=>({status:"rejected",reason:m}))))};const d=document.getElementsByTagName("link"),p=document.querySelector("meta[property=csp-nonce]"),c=p?.nonce||p?.getAttribute("nonce");t=a(n.map(s=>{if(s=R(s,l),s in f)return;f[s]=!0;const i=s.endsWith(".css"),m=i?'[rel="stylesheet"]':"";if(!!l)for(let b=d.length-1;b>=0;b--){const g=d[b];if(g.href===s&&(!i||g.rel==="stylesheet"))return}else if(document.querySelector(`link[href="${s}"]${m}`))return;const u=document.createElement("link");if(u.rel=i?"stylesheet":j,i||(u.as="script"),u.crossOrigin="",u.href=s,c&&u.setAttribute("nonce",c),document.head.appendChild(u),i)return new Promise((b,g)=>{u.addEventListener("load",b),u.addEventListener("error",()=>g(new Error(`Unable to preload CSS for ${s}`)))})}))}function r(a){const d=new Event("vite:preloadError",{cancelable:!0});if(d.payload=a,window.dispatchEvent(d),!d.defaultPrevented)throw a}return t.then(a=>{for(const d of a||[])d.status==="rejected"&&r(d.reason);return e().catch(r)})},E="buddy",S="保镖",P="1.1.0",M="v42 的示例脚本 mod：/buddy 叫来一个保镖，他跟着你走，替你打身边的怪物，血少了自己吃面包；拿着钟按右键能叫他做别的（v45）",L="main.js",N={id:E,name:S,version:P,description:M,script:L},B="garden",O="魔法花园",A="1.1.0",T="v16 的示例脚本 mod：种魔豆（随机刻长大）、挖豆丛自动补种、魔杖（让豆子长大、回血、打生物，挥一下叮的一声）、/garden 和 /grow 命令",H="main.js",W=[{id:"garden:bean_sprout",name:"魔豆芽",textures:"garden:bean_sprout",shape:"cross",hardness:0,item:!1},{id:"garden:bean_plant",name:"魔豆苗",textures:"garden:bean_plant",shape:"cross",hardness:0,item:!1},{id:"garden:bean_bush",name:"魔豆丛",textures:"garden:bean_bush",shape:"cross",hardness:0,light:7,item:!1}],C=[{id:"garden:magic_bean",name:"魔豆"},{id:"garden:wand",name:"魔杖",maxStack:1}],U={"garden:bean_sprout":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a"},rows:["................","................","................","................","................","................","................","................","................","................","....GG....GG....","...GggG..GggG...","....GggsgsgG....","......gssg......",".......ss.......",".......ss......."]},"garden:bean_plant":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0"},rows:["................","................","................","................","......GG........",".....GggG.......","......Gggs......",".......ss..GG...",".......ssGggG...","...GG..ssggG....","..GggG.ss.......","...Gggsss.......","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:bean_bush":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0",P:"#e0b0ff"},rows:["................","......GGG.......","....GGgpPgGG....","...GgggppggGG...","..GgpPgsggpPgG..","..GgppgsggppgG..","...Gggsssgggg...","..GGgpPsgpPgGG..",".GggggppsgppggG.",".Ggggggssgggg...","..GGgpPssgGG....","....ggppssg.....","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:magic_bean":{palette:{d:"#4b2370",p:"#9b59d0",P:"#e0b0ff",y:"#fff3a0"},rows:["................","..........y.....",".........yyy....","..........y.....",".....dddd.......","....dppPPd......","...dpppPPPd.....","...dppppPPd.....","..dpppppPPd.....","..dppppppPd.....","..dpppppppd.....","...dppppppd.....","...ddppppd......",".....dddd.......","................","................"]},"garden:wand":{palette:{b:"#5a3a1a",w:"#8b5a2b",y:"#ffd84a",Y:"#fff6c0"},rows:["................","...........y....","..........yYy...","........yyYYYyy.",".........yYYYy..","..........yYy...",".........wyyy...","........ww..y...",".......ww.......","......ww........",".....ww.........","....ww..........","...bw...........","..bb............","..b.............","................"]}},I={id:B,name:O,version:A,description:T,script:H,blocks:W,items:C,textures:U},q="rubies",Y="红宝石",X="1.3.0",D="示例 mod：红宝石矿石（主世界地下生成）、红宝石块、会发光的红宝石灯、红宝石，合成和烧炼配方，还能用它酿勇气药水、当盔甲纹饰的材料，神龛的箱子里有一种新的纹饰；村民站到红宝石灯旁边会当珠宝匠。",F=[{id:"rubies:ruby_ore",name:"红宝石矿石",textures:"rubies:ruby_ore",hardness:3,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:deepslate_ruby_ore",name:"深层红宝石矿石",textures:"rubies:deepslate_ruby_ore",sound:"deepslate",hardness:4.5,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:ruby_block",name:"红宝石块",textures:"rubies:ruby_block",sound:"metal",redstone:7,sticky:"honey",hardness:5,resistance:6,requiresTool:!0},{id:"rubies:ruby_lamp",name:"红宝石灯",textures:"rubies:ruby_lamp",sound:"glass",hardness:.3,resistance:.3,push:"push_only",light:15}],K=[{id:"rubies:ruby",name:"红宝石"},{id:"rubies:facet_armor_trim_smithing_template",name:"棱面盔甲纹饰锻造模板"}],V=[{id:"rubies:courage",name:"勇气药水",color:"#e0304a",effects:[{id:"strength",duration:1800},{id:"resistance",duration:1800}]},{id:"rubies:strong_courage",name:"勇气药水 II",color:"#ff2038",effects:[{id:"strength",amplifier:1,duration:900},{id:"resistance",amplifier:1,duration:900}]}],J=[{potion:"minecraft:awkward",ingredient:"rubies:ruby",result:"rubies:courage"},{potion:"rubies:courage",ingredient:"minecraft:glowstone_dust",result:"rubies:strong_courage"}],Q={"rubies:ruby_ore":{base:"stone",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:deepslate_ruby_ore":{base:"deepslate",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:ruby_block":{palette:{d:"#5e0a12",m:"#a8182a",r:"#d02a3c",H:"#ff8a94"},rows:["dddddddddddddddd","dmmmmmmmmmmmmmmd","dmmmrrrmmmrrrmmd","dmmHHrmmmrrrmmmd","dmrHrmmmrrrmHmmd","dmrrmmmrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmrrrmmmrrrmmd","dmmrrrmmmrHHmmmd","dmrrrmmmrrHmmmmd","dmrrmmHrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmmmmmmmmmmmmd","dddddddddddddddd"]},"rubies:ruby_lamp":{palette:{g:"#8a6a1c",G:"#d9b23a",r:"#e0453a",o:"#ff7a4a",W:"#ffe0b0"},rows:["gggggggggggggggg","gGGGGGGGGGGGGGGg","gGorrrorrrorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorooooooorrGg","gGorroWWWWorrrGg","gGrrroWWWWorroGg","gGrrooWWWWororGg","gGroroWWWWoorrGg","gGorroooooorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorrrorrrorrGg","gGGGGGGGGGGGGGGg","gggggggggggggggg"]},"rubies:ruby":{palette:{d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["......dddd......",".....drrRRd.....","....drrRRRRd....","...drrrRRRRRd...","..drrrrRRRRRRd..","..drrrrrRRRRRd..","..ddrrrrrRRRdd..","...ddrrrrrRdd...","....ddrrrrdd....",".....ddrrdd.....","......dddd......",".......dd.......","................","................","................","................"]},"rubies:facet_armor_trim_smithing_template":{palette:{k:"#2a2226",s:"#5a4a50",g:"#8a6a1c",G:"#d9b23a",d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["................","..kkkkkkkkkkkk..","..kssssssssssk..","..ksssssrssssk..","..kssssrRrsssk..","..ksssrRrdrssk..","..kssrRrrddrsk..","..ksssrrrdrssk..","..kssssrdrsssk..","..ksssssrssssk..","..kssssssssssk..","..kgkgkgkgkgkk..","..kGGGGGGGGGGk..","..kgggggggggGk..","..kkkkkkkkkkkk..","................"]}},Z={id:q,name:Y,version:X,description:D,blocks:F,items:K,potions:V,brewing:J,textures:Q},ee="minecraft:block",te=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean",functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:2,max:4},add:!1}]}]}],re={type:ee,pools:te},ne="minecraft:block",se=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],oe={type:ne,pools:se},ie="minecraft:block",ae=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],ce={type:ie,pools:ae},me="minecraft:crafting_shapeless",de="misc",le=["minecraft:wheat_seeds","minecraft:glowstone_dust"],ue={id:"garden:magic_bean",count:2},_e={type:me,category:de,ingredients:le,result:ue},pe="minecraft:crafting_shaped",be="equipment",ge=[" G","S "],fe={G:"minecraft:gold_ingot",S:"minecraft:stick"},ye={id:"garden:wand",count:1},he={type:pe,category:be,pattern:ge,key:fe,result:ye},ke=["rubies:ruby_block"],ve={values:ke},we=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block","rubies:ruby_lamp"],Ge={values:we},$e=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block"],xe={values:$e},je=["rubies:ruby"],Re={values:je},ze=["rubies:ruby"],Ee={values:ze},Se="minecraft:night_vision",Pe=2,Me={effect:Se,level:Pe},Le="洞察",Ne="#minecraft:enchantable/mining",Be=2,Oe=3,Ae={base:15,per_level_above_first:9},Te={base:65,per_level_above_first:9},He=4,We=["mainhand"],Ce="minecraft:silk_touch",Ue={"minecraft:block_experience":[{effect:{type:"minecraft:multiply",factor:{type:"minecraft:linear",base:2,per_level_above_first:1}}}]},Ie={description:Le,supported_items:Ne,weight:Be,max_level:Oe,min_cost:Ae,max_cost:Te,anvil_cost:He,slots:We,exclusive_set:Ce,effects:Ue},qe="minecraft:block",Ye=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:deepslate_ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],Xe={type:qe,pools:Ye},De="minecraft:block",Fe=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_block"}],conditions:[{condition:"minecraft:survives_explosion"}]}],Ke={type:De,pools:Fe},Ve="minecraft:block",Je=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp"}],conditions:[{condition:"minecraft:survives_explosion"}]}],Qe={type:Ve,pools:Je},Ze="minecraft:block",et=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],tt={type:Ze,pools:et},rt="minecraft:chest",nt=[{rolls:{type:"minecraft:uniform",min:2,max:4},bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby",weight:10,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:3},add:!1}]},{type:"minecraft:item",name:"minecraft:gold_ingot",weight:5,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:4},add:!1}]},{type:"minecraft:item",name:"minecraft:bread",weight:10,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:3},add:!1}]}]},{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp",weight:1},{type:"minecraft:item",name:"rubies:ruby_block",weight:1},{type:"minecraft:item",name:"minecraft:golden_apple",weight:1}]},{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:facet_armor_trim_smithing_template",weight:1},{type:"minecraft:empty",weight:1}]}],st={type:rt,pools:nt},ot="minecraft:crafting_shaped",it="misc",at={"#":"minecraft:diamond",C:"rubies:ruby_block",S:"rubies:facet_armor_trim_smithing_template"},ct=["#S#","#C#","###"],mt={count:2,id:"rubies:facet_armor_trim_smithing_template"},dt={type:ot,category:it,key:at,pattern:ct,result:mt},lt="minecraft:smithing_trim",ut="rubies:facet_armor_trim_smithing_template",_t="#minecraft:trimmable_armor",pt="#minecraft:trim_materials",bt={type:lt,template:ut,base:_t,addition:pt},gt="minecraft:crafting_shapeless",ft="misc",yt=["rubies:ruby_block"],ht={id:"rubies:ruby",count:9},kt={type:gt,category:ft,ingredients:yt,result:ht},vt="minecraft:crafting_shaped",wt="building",Gt=["###","###","###"],$t={"#":"rubies:ruby"},xt={id:"rubies:ruby_block",count:1},jt={type:vt,category:wt,pattern:Gt,key:$t,result:xt},Rt="minecraft:blasting",zt="misc",Et="rubies:deepslate_ruby_ore",St={id:"rubies:ruby"},Pt=1,Mt=100,Lt={type:Rt,category:zt,ingredient:Et,result:St,experience:Pt,cookingtime:Mt},Nt="minecraft:blasting",Bt="misc",Ot="rubies:ruby_ore",At={id:"rubies:ruby"},Tt=1,Ht=100,Wt={type:Nt,category:Bt,ingredient:Ot,result:At,experience:Tt,cookingtime:Ht},Ct="minecraft:smelting",Ut="misc",It="rubies:deepslate_ruby_ore",qt={id:"rubies:ruby"},Yt=1,Xt=200,Dt={type:Ct,category:Ut,ingredient:It,result:qt,experience:Yt,cookingtime:Xt},Ft="minecraft:smelting",Kt="misc",Vt="rubies:ruby_ore",Jt={id:"rubies:ruby"},Qt=1,Zt=200,er={type:Ft,category:Kt,ingredient:Vt,result:Jt,experience:Qt,cookingtime:Zt},tr="minecraft:crafting_shaped",rr="redstone",nr=[" R ","RGR"," R "],sr={R:"rubies:ruby",G:"minecraft:glowstone"},or={id:"rubies:ruby_lamp",count:1},ir={type:tr,category:rr,pattern:nr,key:sr,result:or},ar={1:{block:"jigsaw[orientation=north_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},2:{block:"jigsaw[orientation=east_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},3:{block:"jigsaw[orientation=south_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},4:{block:"jigsaw[orientation=west_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},"#":"stone_bricks",R:"rubies:ruby_block",L:"rubies:ruby_lamp",s:"stone_brick_slab[type=bottom]","^":"stone_brick_stairs[facing=south]",v:"stone_brick_stairs[facing=north]",">":"stone_brick_stairs[facing=west]","<":"stone_brick_stairs[facing=east]",C:{block:"chest[facing=south]",loot:"rubies:chests/shrine"}},cr=[["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["####1####","#########","#########","#########","4#######2","#########","#########","#########","####3####"],[".........",".#^^^^^#.",".<#####>.",".<#####>.",".<#####>.",".<#####>.",".<#####>.",".#vvvvv#.","........."],[".........",".#.....#.",".........",".........","....R....",".........","....C....",".#.....#.","........."],[".........",".#.....#.",".........",".........","....L....",".........",".........",".#.....#.","........."],[".........",".#.....#.",".........",".........",".........",".........",".........",".#.....#.","........."],[".........",".LsssssL.",".s.....s.",".s.....s.",".s.....s.",".s.....s.",".s.....s.",".LsssssL.","........."],[".........",".........",".........",".........",".........",".........",".........",".........","........."]],mr={key:ar,layers:cr},dr={1:{block:"jigsaw[orientation=south_up]",name:"rubies:path",pool:"empty",final:"stone_bricks"},2:{block:"jigsaw[orientation=north_up]",name:"rubies:end",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},"#":"stone_bricks",L:"rubies:ruby_lamp",w:"stone_brick_wall[up=true]"},lr=[["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["##2##"," ### "," ### "," ### ","#####"," #1# "],["w...w"," ... "," ... "," ... ","w...w"," ... "],[" ...L"," ... "," ... "," ... "," ... "," ... "]],ur={key:dr,layers:lr},_r="ruby",pr="rubies:ruby",br={text:"红宝石质",color:"#d8283c"},gr={asset_name:_r,ingredient:pr,description:br},fr="rubies:facet",yr="rubies:facet_armor_trim_smithing_template",hr={text:"棱面盔甲纹饰"},kr=!1,vr=["...++...","..+##+..",".+#..##.","+#....#-",".##..#-.","..##--..","...--..."],wr={asset_id:fr,template_item:yr,description:hr,decal:kr,art:vr},Gr="珠宝匠",$r="rubies:ruby_lamp",xr="#b02038",jr={name:Gr,station:$r,color:xr},Rr=[{profession:"rubies:jeweler",level:1,want:{id:"rubies:ruby",count:3},give:{id:"minecraft:emerald",count:1},max_uses:16,xp:2},{profession:"rubies:jeweler",level:1,want:{id:"minecraft:emerald",count:2},give:{id:"minecraft:gold_ingot",count:1},max_uses:12,xp:1},{profession:"rubies:jeweler",level:2,want:{id:"minecraft:amethyst_shard",count:8},give:{id:"minecraft:emerald",count:1},max_uses:16,xp:10},{profession:"rubies:jeweler",level:2,want:{id:"minecraft:emerald",count:5},and:{id:"minecraft:clock",count:1},give:{id:"rubies:ruby",count:4},max_uses:12,xp:5},{profession:"rubies:jeweler",level:3,want:{id:"minecraft:emerald",count:12},give:{id:"rubies:ruby_lamp",count:1},max_uses:12,xp:10,price_multiplier:.2},{profession:"rubies:jeweler",level:4,want:{id:"minecraft:diamond",count:1},give:{id:"minecraft:emerald",count:1},max_uses:12,xp:30,price_multiplier:.2},{profession:"rubies:jeweler",level:5,want:{id:"minecraft:emerald",count:24},and:{id:"rubies:ruby",count:2},give:{id:"minecraft:diamond_pickaxe",count:1,enchantments:{"minecraft:fortune":2,"minecraft:efficiency":3}},max_uses:3,xp:30,price_multiplier:.2}],zr="add_features",Er="#minecraft:is_overworld",Sr=["rubies:ore_ruby"],Pr="underground_ores",Mr={type:zr,biomes:Er,features:Sr,step:Pr},Lr="minecraft:ore",Nr={size:6,discard_chance_on_air_exposure:.3,targets:[{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:stone_ore_replaceables"},state:{Name:"rubies:ruby_ore"}},{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:deepslate_ore_replaceables"},state:{Name:"rubies:deepslate_ruby_ore"}}]},Br={type:Lr,config:Nr},Or="rubies:ore_ruby",Ar=[{type:"minecraft:count",count:6},{type:"minecraft:in_square"},{type:"minecraft:height_range",height:{type:"minecraft:trapezoid",min_inclusive:{absolute:-48},max_inclusive:{absolute:32}}},{type:"minecraft:biome"}],Tr={feature:Or,placement:Ar},Hr=[{processor_type:"minecraft:rule",rules:[{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_bricks",probability:.2},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:cracked_stone_bricks"}},{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_bricks",probability:.25},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:mossy_stone_bricks"}},{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_brick_slab",probability:.3},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:air"}}]}],Wr={processors:Hr},Cr="minecraft:jigsaw",Ur=["minecraft:plains","minecraft:sunflower_plains","minecraft:forest","minecraft:flower_forest","minecraft:birch_forest","minecraft:meadow","minecraft:savanna","minecraft:taiga","minecraft:snowy_plains","minecraft:desert"],Ir="surface_structures",qr={},Yr="rubies:shrine/start",Xr=3,Dr={absolute:-4},Fr="WORLD_SURFACE_WG",Kr=40,Vr=!1,Jr={type:Cr,biomes:Ur,step:Ir,spawn_overrides:qr,start_pool:Yr,size:Xr,start_height:Dr,project_start_to_heightmap:Fr,max_distance_from_center:Kr,use_expansion_hack:Vr},Qr=[{structure:"rubies:shrine",weight:1}],Zr={type:"minecraft:random_spread",spacing:20,separation:8,salt:738211},en={structures:Qr,placement:Zr},tn="minecraft:empty",rn=[{weight:2,element:{element_type:"minecraft:single_pool_element",location:"rubies:shrine/path",projection:"rigid",processors:"rubies:old_stone"}},{weight:1,element:{element_type:"minecraft:empty_pool_element"}}],nn={fallback:tn,elements:rn},sn="minecraft:empty",on=[{weight:1,element:{element_type:"minecraft:single_pool_element",location:"rubies:shrine/altar",projection:"rigid",processors:"rubies:old_stone"}}],an={fallback:sn,elements:on},cn={"wand.heal":{sounds:[{name:"block.amethyst_cluster.hit",type:"event",pitch:1.4},{name:"entity.experience_orb.pickup",type:"event",pitch:.8}]}},mn=`// 保镖（v42 的示例）：世界里可以有别的人了，这里教他跟着你、替你打怪。
// 他和你一样是个玩家：会挨打、会饿、会死，所以要给他剑、盔甲和吃的。这里只管“按哪个键”，别的都是游戏自己的规则。
const NAME = '保镖'
const REACH = 2.8 // 剑够得着多远
const SIGHT = 10 // 多近的怪物才管
const CALM = ['enderman', 'zombified_piglin', 'piglin'].map((k) => 'minecraft:' + k) // 不惹就没事的
const FOES = /^minecraft:(zombie|husk|drowned|skeleton|stray|bogged|creeper|spider|cave_spider|witch|slime|silverfish|zombie_villager|wither_skeleton|blaze|magma_cube|hoglin|piglin_brute)$/

let cooldown = 0
let boss = '' // 跟着谁；空着是守在原地
const buddy = () => mc.players.find((p) => p.name === NAME)

mc.command(
  'buddy',
  () => {
    const old = buddy()
    if (old) {
      old.leave()
      return \`\${NAME}走了\`
    }
    const p = mc.addPlayer(NAME, { x: mc.player.x, y: mc.player.y, z: mc.player.z, mode: 'survival' })
    p.give('minecraft:iron_sword')
    p.give('minecraft:bread', 16)
    boss = mc.player.name
    p.say('跟着你走。拿着钟按右键，告诉我做什么')
    return \`叫来了\${NAME}，再输入一次 /buddy 让他走\`
  },
  { description: '叫来、送走一个保镖' }
)

mc.on('tick', () => {
  const p = buddy()
  if (!p || p.health <= 0) return
  if (cooldown > 0) cooldown--
  const far = (m) => Math.hypot(m.x - p.x, m.y - p.y, m.z - p.z)
  const foe = mc.world.getMobs(p.x, p.y, p.z, SIGHT).find((m) => FOES.test(m.type) || (CALM.includes(m.type) && m.hunting))
  // 没有怪物、血也不多了：吃面包
  const eating = !foe && p.health < p.maxHealth - 4 && p.food < 20
  p.select(eating ? 1 : 0)
  p.press({ use: eating })
  if (!foe) {
    p.press({ forward: 0, sprint: false })
    return p.follow(mc.players.some((o) => o.name === boss) ? boss : null)
  }
  p.follow(null)
  p.lookAt(foe.x, foe.y + 0.8, foe.z)
  p.press({ forward: far(foe) > REACH - 0.4 ? 1 : 0, sprint: far(foe) > 5 })
  if (far(foe) < REACH && cooldown === 0) {
    p.click('left')
    cooldown = 13 // 剑挥一下要歇 12.5 tick
  }
})

// 自己的界面（v45）：拿着钟按右键，翻开一排按钮。来做客的朋友也能用，保镖就跟着他走
mc.on('useItem', (e) => {
  if (e.item?.id !== 'minecraft:clock' || !buddy()) return
  e.cancel()
  mc.openMenu(e.player, {
    title: \`\${NAME}，\${boss ? \`跟着\${boss}\` : '守在这里'}\`,
    items: { 0: { item: 'lead', name: '跟着我' }, 1: { item: 'shield', name: '守在这里' }, 2: { item: 'bread', name: '给他 16 个面包' }, 8: { item: 'oak_door', name: '走吧' } },
    onClick: ({ slot, menu }) => {
      const p = buddy()
      if (!p) return menu.close()
      if (slot === 0) boss = e.player.name
      if (slot === 1) boss = ''
      if (slot === 2) p.give('minecraft:bread', 16)
      if (slot === 8) p.leave()
      if (slot <= 2 || slot === 8) menu.close()
    }
  })
})

// 他打死了、被打死了，说一声
mc.on('death', (e) => {
  if (e.name === NAME) mc.message(\`\${NAME}倒下了，一会儿自己回来\`)
})
`,dn=`// 魔法花园：v16 的示例脚本 mod。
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
`,ln=Object.assign({"/mods/buddy/mod.json":N,"/mods/garden/mod.json":I,"/mods/rubies/mod.json":Z}),un=Object.assign({"/mods/garden/data/garden/loot_table/blocks/bean_bush.json":re,"/mods/garden/data/garden/loot_table/blocks/bean_plant.json":oe,"/mods/garden/data/garden/loot_table/blocks/bean_sprout.json":ce,"/mods/garden/data/garden/recipe/magic_bean.json":_e,"/mods/garden/data/garden/recipe/wand.json":he,"/mods/rubies/data/minecraft/tags/block/beacon_base_blocks.json":ve,"/mods/rubies/data/minecraft/tags/block/mineable/pickaxe.json":Ge,"/mods/rubies/data/minecraft/tags/block/needs_iron_tool.json":xe,"/mods/rubies/data/minecraft/tags/item/beacon_payment_items.json":Re,"/mods/rubies/data/minecraft/tags/item/trim_materials.json":Ee,"/mods/rubies/data/rubies/beacon_effect/night_vision.json":Me,"/mods/rubies/data/rubies/enchantment/insight.json":Ie,"/mods/rubies/data/rubies/loot_table/blocks/deepslate_ruby_ore.json":Xe,"/mods/rubies/data/rubies/loot_table/blocks/ruby_block.json":Ke,"/mods/rubies/data/rubies/loot_table/blocks/ruby_lamp.json":Qe,"/mods/rubies/data/rubies/loot_table/blocks/ruby_ore.json":tt,"/mods/rubies/data/rubies/loot_table/chests/shrine.json":st,"/mods/rubies/data/rubies/recipe/facet_armor_trim_smithing_template.json":dt,"/mods/rubies/data/rubies/recipe/facet_armor_trim_smithing_template_smithing_trim.json":bt,"/mods/rubies/data/rubies/recipe/ruby.json":kt,"/mods/rubies/data/rubies/recipe/ruby_block.json":jt,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_deepslate_ruby_ore.json":Lt,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_ruby_ore.json":Wt,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_deepslate_ruby_ore.json":Dt,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_ruby_ore.json":er,"/mods/rubies/data/rubies/recipe/ruby_lamp.json":ir,"/mods/rubies/data/rubies/structure/shrine/altar.json":mr,"/mods/rubies/data/rubies/structure/shrine/path.json":ur,"/mods/rubies/data/rubies/trim_material/ruby.json":gr,"/mods/rubies/data/rubies/trim_pattern/facet.json":wr,"/mods/rubies/data/rubies/villager_profession/jeweler.json":jr,"/mods/rubies/data/rubies/villager_trade/jeweler.json":Rr,"/mods/rubies/data/rubies/worldgen/biome_modifier/add_ruby_ore.json":Mr,"/mods/rubies/data/rubies/worldgen/configured_feature/ore_ruby.json":Br,"/mods/rubies/data/rubies/worldgen/placed_feature/ore_ruby.json":Tr,"/mods/rubies/data/rubies/worldgen/processor_list/old_stone.json":Wr,"/mods/rubies/data/rubies/worldgen/structure/shrine.json":Jr,"/mods/rubies/data/rubies/worldgen/structure_set/shrines.json":en,"/mods/rubies/data/rubies/worldgen/template_pool/shrine/paths.json":nn,"/mods/rubies/data/rubies/worldgen/template_pool/shrine/start.json":an}),_n={...Object.assign({"/mods/garden/assets/garden/sounds.json":cn}),...Object.assign({})},pn=Object.assign({"/mods/buddy/main.js":mn,"/mods/garden/main.js":dn});function bn(){return Object.entries(ln).sort(([o],[e])=>o<e?-1:1).map(([o,e])=>{const n=o.slice(0,-8),l=Object.fromEntries(Object.entries({...un,..._n}).flatMap(([r,a])=>r.startsWith(n)?[[r.slice(n.length),a]]:[])),t=e.script===void 0?void 0:pn[n+e.script];if(e.script!==void 0&&t===void 0)throw new Error(`mod ${e.id}：mod.json 里写了 script: ${e.script}，但文件夹里没有这个文件`);return t===void 0?{manifest:e,files:l}:{manifest:e,files:l,script:t}})}function gn(o,e,n,l){const t=l===null?null:new Set(l.split(",").map(c=>c.trim()).filter(Boolean)),r=new Map,a=(c,s,i)=>{const m=c.manifest,_=String(m?.id??i??"?"),u=s==="installed"&&r.get(_)?.entry.source==="bundled";r.set(_,{pkg:c,entry:{id:_,name:String(m?.name??_),version:String(m?.version??""),description:String(m?.description??""),source:s,...i?{file:i}:{},enabled:!n.has(_),loaded:!1,...u?{overrides:u}:{},...c.script!==void 0?{script:!0}:{}}})};for(const c of o)a(c,"bundled");for(const c of e)a(c.pkg,"installed",c.file);const d=[],p=[];for(const[c,{pkg:s,entry:i}]of[...r].sort(([m],[_])=>m<_?-1:1))if(p.push(i),!(!i.enabled||t&&!t.has(c)))try{k(s.manifest),d.push(s),i.loaded=!0}catch(m){i.error=m.message}return{mods:d,catalog:p}}let y=[];try{y=await v()}catch(o){console.warn("读不了装的 mod（IndexedDB 不可用？）",o)}const{mods:h,catalog:fn}=gn(bn(),y,w(),new URLSearchParams(location.search).get("mods"));G(h);x(fn);try{await z(()=>import("./game-CMuHST08.js"),__vite__mapDeps([0,1,2]),import.meta.url)}catch(o){console.error(o),yn(o,h.map(e=>e.manifest.id))}function yn(o,e){const n=document.createElement("div");n.id="bootError",n.style.cssText="position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#eee;font-family:sans-serif",n.innerHTML=`<div style="max-width:640px;padding:24px;background:#222;border-radius:8px"><h1>游戏没能启动</h1><pre style="white-space:pre-wrap;color:#f88"></pre>
    <p>${e.length?`加载了 ${e.length} 个 mod（${e.join("、")}），可能是其中某个有问题。`:"没有加载 mod。"}</p>
    ${e.length?'<button style="padding:8px 16px;font-size:16px">关掉所有 mod 并重新加载</button>':""}</div>`,n.querySelector("pre").textContent=o.message,n.querySelector("button")?.addEventListener("click",()=>{$(e),location.reload()}),document.body.append(n)}
//# sourceMappingURL=index-DZZ7u3Ec.js.map
