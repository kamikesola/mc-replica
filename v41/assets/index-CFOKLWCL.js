const __vite__mapDeps=(i,m=__vite__mapDeps,d=(m.f||(m.f=["./game-BPxyuewX.js","./storage-DlPMq_2W.js","./game-B2_1KRas.css"])))=>i.map(i=>d[i]);
import{v as k,i as w,d as v,s as G,a as x,b as $}from"./storage-DlPMq_2W.js";(function(){const e=document.createElement("link").relList;if(e&&e.supports&&e.supports("modulepreload"))return;for(const t of document.querySelectorAll('link[rel="modulepreload"]'))l(t);new MutationObserver(t=>{for(const r of t)if(r.type==="childList")for(const a of r.addedNodes)a.tagName==="LINK"&&a.rel==="modulepreload"&&l(a)}).observe(document,{childList:!0,subtree:!0});function n(t){const r={};return t.integrity&&(r.integrity=t.integrity),t.referrerPolicy&&(r.referrerPolicy=t.referrerPolicy),t.crossOrigin==="use-credentials"?r.credentials="include":t.crossOrigin==="anonymous"?r.credentials="omit":r.credentials="same-origin",r}function l(t){if(t.ep)return;t.ep=!0;const r=n(t);fetch(t.href,r)}})();const j="modulepreload",R=function(o,e){return new URL(o,e).href},f={},P=function(e,n,l){let t=Promise.resolve();if(n&&n.length>0){let a=function(s){return Promise.all(s.map(i=>Promise.resolve(i).then(m=>({status:"fulfilled",value:m}),m=>({status:"rejected",reason:m}))))};const d=document.getElementsByTagName("link"),b=document.querySelector("meta[property=csp-nonce]"),c=b?.nonce||b?.getAttribute("nonce");t=a(n.map(s=>{if(s=R(s,l),s in f)return;f[s]=!0;const i=s.endsWith(".css"),m=i?'[rel="stylesheet"]':"";if(!!l)for(let p=d.length-1;p>=0;p--){const g=d[p];if(g.href===s&&(!i||g.rel==="stylesheet"))return}else if(document.querySelector(`link[href="${s}"]${m}`))return;const _=document.createElement("link");if(_.rel=i?"stylesheet":j,i||(_.as="script"),_.crossOrigin="",_.href=s,c&&_.setAttribute("nonce",c),document.head.appendChild(_),i)return new Promise((p,g)=>{_.addEventListener("load",p),_.addEventListener("error",()=>g(new Error(`Unable to preload CSS for ${s}`)))})}))}function r(a){const d=new Event("vite:preloadError",{cancelable:!0});if(d.payload=a,window.dispatchEvent(d),!d.defaultPrevented)throw a}return t.then(a=>{for(const d of a||[])d.status==="rejected"&&r(d.reason);return e().catch(r)})},z="garden",S="魔法花园",E="1.1.0",L="v16 的示例脚本 mod：种魔豆（随机刻长大）、挖豆丛自动补种、魔杖（让豆子长大、回血、打生物，挥一下叮的一声）、/garden 和 /grow 命令",B="main.js",M=[{id:"garden:bean_sprout",name:"魔豆芽",textures:"garden:bean_sprout",shape:"cross",hardness:0,item:!1},{id:"garden:bean_plant",name:"魔豆苗",textures:"garden:bean_plant",shape:"cross",hardness:0,item:!1},{id:"garden:bean_bush",name:"魔豆丛",textures:"garden:bean_bush",shape:"cross",hardness:0,light:7,item:!1}],O=[{id:"garden:magic_bean",name:"魔豆"},{id:"garden:wand",name:"魔杖",maxStack:1}],T={"garden:bean_sprout":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a"},rows:["................","................","................","................","................","................","................","................","................","................","....GG....GG....","...GggG..GggG...","....GggsgsgG....","......gssg......",".......ss.......",".......ss......."]},"garden:bean_plant":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0"},rows:["................","................","................","................","......GG........",".....GggG.......","......Gggs......",".......ss..GG...",".......ssGggG...","...GG..ssggG....","..GggG.ss.......","...Gggsss.......","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:bean_bush":{palette:{g:"#3f9e3a",G:"#7fd96a",s:"#2f6e2a",p:"#9b59d0",P:"#e0b0ff"},rows:["................","......GGG.......","....GGgpPgGG....","...GgggppggGG...","..GgpPgsggpPgG..","..GgppgsggppgG..","...Gggsssgggg...","..GGgpPsgpPgGG..",".GggggppsgppggG.",".Ggggggssgggg...","..GGgpPssgGG....","....ggppssg.....","......gss.......",".......ss.......",".......ss.......",".......ss......."]},"garden:magic_bean":{palette:{d:"#4b2370",p:"#9b59d0",P:"#e0b0ff",y:"#fff3a0"},rows:["................","..........y.....",".........yyy....","..........y.....",".....dddd.......","....dppPPd......","...dpppPPPd.....","...dppppPPd.....","..dpppppPPd.....","..dppppppPd.....","..dpppppppd.....","...dppppppd.....","...ddppppd......",".....dddd.......","................","................"]},"garden:wand":{palette:{b:"#5a3a1a",w:"#8b5a2b",y:"#ffd84a",Y:"#fff6c0"},rows:["................","...........y....","..........yYy...","........yyYYYyy.",".........yYYYy..","..........yYy...",".........wyyy...","........ww..y...",".......ww.......","......ww........",".....ww.........","....ww..........","...bw...........","..bb............","..b.............","................"]}},N={id:z,name:S,version:E,description:L,script:B,blocks:M,items:O,textures:T},W="rubies",H="红宝石",U="1.3.0",A="示例 mod：红宝石矿石（主世界地下生成）、红宝石块、会发光的红宝石灯、红宝石，合成和烧炼配方，还能用它酿勇气药水、当盔甲纹饰的材料，神龛的箱子里有一种新的纹饰；村民站到红宝石灯旁边会当珠宝匠。",q=[{id:"rubies:ruby_ore",name:"红宝石矿石",textures:"rubies:ruby_ore",hardness:3,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:deepslate_ruby_ore",name:"深层红宝石矿石",textures:"rubies:deepslate_ruby_ore",sound:"deepslate",hardness:4.5,resistance:3,requiresTool:!0,experience:[3,7]},{id:"rubies:ruby_block",name:"红宝石块",textures:"rubies:ruby_block",sound:"metal",redstone:7,sticky:"honey",hardness:5,resistance:6,requiresTool:!0},{id:"rubies:ruby_lamp",name:"红宝石灯",textures:"rubies:ruby_lamp",sound:"glass",hardness:.3,resistance:.3,push:"push_only",light:15}],C=[{id:"rubies:ruby",name:"红宝石"},{id:"rubies:facet_armor_trim_smithing_template",name:"棱面盔甲纹饰锻造模板"}],I=[{id:"rubies:courage",name:"勇气药水",color:"#e0304a",effects:[{id:"strength",duration:1800},{id:"resistance",duration:1800}]},{id:"rubies:strong_courage",name:"勇气药水 II",color:"#ff2038",effects:[{id:"strength",amplifier:1,duration:900},{id:"resistance",amplifier:1,duration:900}]}],Y=[{potion:"minecraft:awkward",ingredient:"rubies:ruby",result:"rubies:courage"},{potion:"rubies:courage",ingredient:"minecraft:glowstone_dust",result:"rubies:strong_courage"}],X={"rubies:ruby_ore":{base:"stone",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:deepslate_ruby_ore":{base:"deepslate",palette:{R:"#f05a66",r:"#c4232f",d:"#7c0f19"},rows:["................","..dr............","..dRr......dr...","...rd......dRr..","............rd..","................","......dr........","......dRr.......",".......rd.......",".dr.........dr..",".dRr........dRr.","..rd.........rd.","........dr......","........dRr.....",".........rd.....","................"]},"rubies:ruby_block":{palette:{d:"#5e0a12",m:"#a8182a",r:"#d02a3c",H:"#ff8a94"},rows:["dddddddddddddddd","dmmmmmmmmmmmmmmd","dmmmrrrmmmrrrmmd","dmmHHrmmmrrrmmmd","dmrHrmmmrrrmHmmd","dmrrmmmrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmrrrmmmrrrmmd","dmmrrrmmmrHHmmmd","dmrrrmmmrrHmmmmd","dmrrmmHrrrmmmrmd","dmrmmmrrrmmmrrmd","dmmmmrrrmmmrrrmd","dmmmmmmmmmmmmmmd","dddddddddddddddd"]},"rubies:ruby_lamp":{palette:{g:"#8a6a1c",G:"#d9b23a",r:"#e0453a",o:"#ff7a4a",W:"#ffe0b0"},rows:["gggggggggggggggg","gGGGGGGGGGGGGGGg","gGorrrorrrorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorooooooorrGg","gGorroWWWWorrrGg","gGrrroWWWWorroGg","gGrrooWWWWororGg","gGroroWWWWoorrGg","gGorroooooorrrGg","gGrrrorrrorrroGg","gGrrorrrorrrorGg","gGrorrrorrrorrGg","gGGGGGGGGGGGGGGg","gggggggggggggggg"]},"rubies:ruby":{palette:{d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["......dddd......",".....drrRRd.....","....drrRRRRd....","...drrrRRRRRd...","..drrrrRRRRRRd..","..drrrrrRRRRRd..","..ddrrrrrRRRdd..","...ddrrrrrRdd...","....ddrrrrdd....",".....ddrrdd.....","......dddd......",".......dd.......","................","................","................","................"]},"rubies:facet_armor_trim_smithing_template":{palette:{k:"#2a2226",s:"#5a4a50",g:"#8a6a1c",G:"#d9b23a",d:"#6e0c16",r:"#c4232f",R:"#f2606c"},rows:["................","..kkkkkkkkkkkk..","..kssssssssssk..","..ksssssrssssk..","..kssssrRrsssk..","..ksssrRrdrssk..","..kssrRrrddrsk..","..ksssrrrdrssk..","..kssssrdrsssk..","..ksssssrssssk..","..kssssssssssk..","..kgkgkgkgkgkk..","..kGGGGGGGGGGk..","..kgggggggggGk..","..kkkkkkkkkkkk..","................"]}},D={id:W,name:H,version:U,description:A,blocks:q,items:C,potions:I,brewing:Y,textures:X},F="minecraft:block",K=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean",functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:2,max:4},add:!1}]}]}],V={type:F,pools:K},J="minecraft:block",Q=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],Z={type:J,pools:Q},ee="minecraft:block",te=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"garden:magic_bean"}]}],re={type:ee,pools:te},ne="minecraft:crafting_shapeless",se="misc",oe=["minecraft:wheat_seeds","minecraft:glowstone_dust"],ie={id:"garden:magic_bean",count:2},ae={type:ne,category:se,ingredients:oe,result:ie},ce="minecraft:crafting_shaped",me="equipment",de=[" G","S "],le={G:"minecraft:gold_ingot",S:"minecraft:stick"},_e={id:"garden:wand",count:1},ue={type:ce,category:me,pattern:de,key:le,result:_e},be=["rubies:ruby_block"],pe={values:be},ge=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block","rubies:ruby_lamp"],fe={values:ge},ye=["rubies:ruby_ore","rubies:deepslate_ruby_ore","rubies:ruby_block"],he={values:ye},ke=["rubies:ruby"],we={values:ke},ve=["rubies:ruby"],Ge={values:ve},xe="minecraft:night_vision",$e=2,je={effect:xe,level:$e},Re="洞察",Pe="#minecraft:enchantable/mining",ze=2,Se=3,Ee={base:15,per_level_above_first:9},Le={base:65,per_level_above_first:9},Be=4,Me=["mainhand"],Oe="minecraft:silk_touch",Te={"minecraft:block_experience":[{effect:{type:"minecraft:multiply",factor:{type:"minecraft:linear",base:2,per_level_above_first:1}}}]},Ne={description:Re,supported_items:Pe,weight:ze,max_level:Se,min_cost:Ee,max_cost:Le,anvil_cost:Be,slots:Me,exclusive_set:Oe,effects:Te},We="minecraft:block",He=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:deepslate_ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],Ue={type:We,pools:He},Ae="minecraft:block",qe=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_block"}],conditions:[{condition:"minecraft:survives_explosion"}]}],Ce={type:Ae,pools:qe},Ie="minecraft:block",Ye=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp"}],conditions:[{condition:"minecraft:survives_explosion"}]}],Xe={type:Ie,pools:Ye},De="minecraft:block",Fe=[{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:alternatives",children:[{type:"minecraft:item",name:"rubies:ruby_ore",conditions:[{condition:"minecraft:match_tool",predicate:{predicates:{"minecraft:enchantments":[{enchantments:"minecraft:silk_touch",levels:{min:1}}]}}}]},{type:"minecraft:item",name:"rubies:ruby",functions:[{function:"minecraft:apply_bonus",enchantment:"minecraft:fortune",formula:"minecraft:ore_drops"},{function:"minecraft:explosion_decay"}]}]}]}],Ke={type:De,pools:Fe},Ve="minecraft:chest",Je=[{rolls:{type:"minecraft:uniform",min:2,max:4},bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby",weight:10,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:3},add:!1}]},{type:"minecraft:item",name:"minecraft:gold_ingot",weight:5,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:4},add:!1}]},{type:"minecraft:item",name:"minecraft:bread",weight:10,functions:[{function:"minecraft:set_count",count:{type:"minecraft:uniform",min:1,max:3},add:!1}]}]},{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:ruby_lamp",weight:1},{type:"minecraft:item",name:"rubies:ruby_block",weight:1},{type:"minecraft:item",name:"minecraft:golden_apple",weight:1}]},{rolls:1,bonus_rolls:0,entries:[{type:"minecraft:item",name:"rubies:facet_armor_trim_smithing_template",weight:1},{type:"minecraft:empty",weight:1}]}],Qe={type:Ve,pools:Je},Ze="minecraft:crafting_shaped",et="misc",tt={"#":"minecraft:diamond",C:"rubies:ruby_block",S:"rubies:facet_armor_trim_smithing_template"},rt=["#S#","#C#","###"],nt={count:2,id:"rubies:facet_armor_trim_smithing_template"},st={type:Ze,category:et,key:tt,pattern:rt,result:nt},ot="minecraft:smithing_trim",it="rubies:facet_armor_trim_smithing_template",at="#minecraft:trimmable_armor",ct="#minecraft:trim_materials",mt={type:ot,template:it,base:at,addition:ct},dt="minecraft:crafting_shapeless",lt="misc",_t=["rubies:ruby_block"],ut={id:"rubies:ruby",count:9},bt={type:dt,category:lt,ingredients:_t,result:ut},pt="minecraft:crafting_shaped",gt="building",ft=["###","###","###"],yt={"#":"rubies:ruby"},ht={id:"rubies:ruby_block",count:1},kt={type:pt,category:gt,pattern:ft,key:yt,result:ht},wt="minecraft:blasting",vt="misc",Gt="rubies:deepslate_ruby_ore",xt={id:"rubies:ruby"},$t=1,jt=100,Rt={type:wt,category:vt,ingredient:Gt,result:xt,experience:$t,cookingtime:jt},Pt="minecraft:blasting",zt="misc",St="rubies:ruby_ore",Et={id:"rubies:ruby"},Lt=1,Bt=100,Mt={type:Pt,category:zt,ingredient:St,result:Et,experience:Lt,cookingtime:Bt},Ot="minecraft:smelting",Tt="misc",Nt="rubies:deepslate_ruby_ore",Wt={id:"rubies:ruby"},Ht=1,Ut=200,At={type:Ot,category:Tt,ingredient:Nt,result:Wt,experience:Ht,cookingtime:Ut},qt="minecraft:smelting",Ct="misc",It="rubies:ruby_ore",Yt={id:"rubies:ruby"},Xt=1,Dt=200,Ft={type:qt,category:Ct,ingredient:It,result:Yt,experience:Xt,cookingtime:Dt},Kt="minecraft:crafting_shaped",Vt="redstone",Jt=[" R ","RGR"," R "],Qt={R:"rubies:ruby",G:"minecraft:glowstone"},Zt={id:"rubies:ruby_lamp",count:1},er={type:Kt,category:Vt,pattern:Jt,key:Qt,result:Zt},tr={1:{block:"jigsaw[orientation=north_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},2:{block:"jigsaw[orientation=east_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},3:{block:"jigsaw[orientation=south_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},4:{block:"jigsaw[orientation=west_up]",name:"rubies:altar",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},"#":"stone_bricks",R:"rubies:ruby_block",L:"rubies:ruby_lamp",s:"stone_brick_slab[type=bottom]","^":"stone_brick_stairs[facing=south]",v:"stone_brick_stairs[facing=north]",">":"stone_brick_stairs[facing=west]","<":"stone_brick_stairs[facing=east]",C:{block:"chest[facing=south]",loot:"rubies:chests/shrine"}},rr=[["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["#########","#########","#########","#########","#########","#########","#########","#########","#########"],["####1####","#########","#########","#########","4#######2","#########","#########","#########","####3####"],[".........",".#^^^^^#.",".<#####>.",".<#####>.",".<#####>.",".<#####>.",".<#####>.",".#vvvvv#.","........."],[".........",".#.....#.",".........",".........","....R....",".........","....C....",".#.....#.","........."],[".........",".#.....#.",".........",".........","....L....",".........",".........",".#.....#.","........."],[".........",".#.....#.",".........",".........",".........",".........",".........",".#.....#.","........."],[".........",".LsssssL.",".s.....s.",".s.....s.",".s.....s.",".s.....s.",".s.....s.",".LsssssL.","........."],[".........",".........",".........",".........",".........",".........",".........",".........","........."]],nr={key:tr,layers:rr},sr={1:{block:"jigsaw[orientation=south_up]",name:"rubies:path",pool:"empty",final:"stone_bricks"},2:{block:"jigsaw[orientation=north_up]",name:"rubies:end",target:"rubies:path",pool:"rubies:shrine/paths",final:"stone_bricks"},"#":"stone_bricks",L:"rubies:ruby_lamp",w:"stone_brick_wall[up=true]"},or=[["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["#####"," ### "," ### "," ### ","#####"," ### "],["##2##"," ### "," ### "," ### ","#####"," #1# "],["w...w"," ... "," ... "," ... ","w...w"," ... "],[" ...L"," ... "," ... "," ... "," ... "," ... "]],ir={key:sr,layers:or},ar="ruby",cr="rubies:ruby",mr={text:"红宝石质",color:"#d8283c"},dr={asset_name:ar,ingredient:cr,description:mr},lr="rubies:facet",_r="rubies:facet_armor_trim_smithing_template",ur={text:"棱面盔甲纹饰"},br=!1,pr=["...++...","..+##+..",".+#..##.","+#....#-",".##..#-.","..##--..","...--..."],gr={asset_id:lr,template_item:_r,description:ur,decal:br,art:pr},fr="珠宝匠",yr="rubies:ruby_lamp",hr="#b02038",kr={name:fr,station:yr,color:hr},wr=[{profession:"rubies:jeweler",level:1,want:{id:"rubies:ruby",count:3},give:{id:"minecraft:emerald",count:1},max_uses:16,xp:2},{profession:"rubies:jeweler",level:1,want:{id:"minecraft:emerald",count:2},give:{id:"minecraft:gold_ingot",count:1},max_uses:12,xp:1},{profession:"rubies:jeweler",level:2,want:{id:"minecraft:amethyst_shard",count:8},give:{id:"minecraft:emerald",count:1},max_uses:16,xp:10},{profession:"rubies:jeweler",level:2,want:{id:"minecraft:emerald",count:5},and:{id:"minecraft:clock",count:1},give:{id:"rubies:ruby",count:4},max_uses:12,xp:5},{profession:"rubies:jeweler",level:3,want:{id:"minecraft:emerald",count:12},give:{id:"rubies:ruby_lamp",count:1},max_uses:12,xp:10,price_multiplier:.2},{profession:"rubies:jeweler",level:4,want:{id:"minecraft:diamond",count:1},give:{id:"minecraft:emerald",count:1},max_uses:12,xp:30,price_multiplier:.2},{profession:"rubies:jeweler",level:5,want:{id:"minecraft:emerald",count:24},and:{id:"rubies:ruby",count:2},give:{id:"minecraft:diamond_pickaxe",count:1,enchantments:{"minecraft:fortune":2,"minecraft:efficiency":3}},max_uses:3,xp:30,price_multiplier:.2}],vr="add_features",Gr="#minecraft:is_overworld",xr=["rubies:ore_ruby"],$r="underground_ores",jr={type:vr,biomes:Gr,features:xr,step:$r},Rr="minecraft:ore",Pr={size:6,discard_chance_on_air_exposure:.3,targets:[{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:stone_ore_replaceables"},state:{Name:"rubies:ruby_ore"}},{target:{predicate_type:"minecraft:tag_match",tag:"minecraft:deepslate_ore_replaceables"},state:{Name:"rubies:deepslate_ruby_ore"}}]},zr={type:Rr,config:Pr},Sr="rubies:ore_ruby",Er=[{type:"minecraft:count",count:6},{type:"minecraft:in_square"},{type:"minecraft:height_range",height:{type:"minecraft:trapezoid",min_inclusive:{absolute:-48},max_inclusive:{absolute:32}}},{type:"minecraft:biome"}],Lr={feature:Sr,placement:Er},Br=[{processor_type:"minecraft:rule",rules:[{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_bricks",probability:.2},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:cracked_stone_bricks"}},{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_bricks",probability:.25},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:mossy_stone_bricks"}},{input_predicate:{predicate_type:"minecraft:random_block_match",block:"minecraft:stone_brick_slab",probability:.3},location_predicate:{predicate_type:"minecraft:always_true"},output_state:{Name:"minecraft:air"}}]}],Mr={processors:Br},Or="minecraft:jigsaw",Tr=["minecraft:plains","minecraft:sunflower_plains","minecraft:forest","minecraft:flower_forest","minecraft:birch_forest","minecraft:meadow","minecraft:savanna","minecraft:taiga","minecraft:snowy_plains","minecraft:desert"],Nr="surface_structures",Wr={},Hr="rubies:shrine/start",Ur=3,Ar={absolute:-4},qr="WORLD_SURFACE_WG",Cr=40,Ir=!1,Yr={type:Or,biomes:Tr,step:Nr,spawn_overrides:Wr,start_pool:Hr,size:Ur,start_height:Ar,project_start_to_heightmap:qr,max_distance_from_center:Cr,use_expansion_hack:Ir},Xr=[{structure:"rubies:shrine",weight:1}],Dr={type:"minecraft:random_spread",spacing:20,separation:8,salt:738211},Fr={structures:Xr,placement:Dr},Kr="minecraft:empty",Vr=[{weight:2,element:{element_type:"minecraft:single_pool_element",location:"rubies:shrine/path",projection:"rigid",processors:"rubies:old_stone"}},{weight:1,element:{element_type:"minecraft:empty_pool_element"}}],Jr={fallback:Kr,elements:Vr},Qr="minecraft:empty",Zr=[{weight:1,element:{element_type:"minecraft:single_pool_element",location:"rubies:shrine/altar",projection:"rigid",processors:"rubies:old_stone"}}],en={fallback:Qr,elements:Zr},tn={"wand.heal":{sounds:[{name:"block.amethyst_cluster.hit",type:"event",pitch:1.4},{name:"entity.experience_orb.pickup",type:"event",pitch:.8}]}},rn=`// 魔法花园：v16 的示例脚本 mod。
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
`,nn=Object.assign({"/mods/garden/mod.json":N,"/mods/rubies/mod.json":D}),sn=Object.assign({"/mods/garden/data/garden/loot_table/blocks/bean_bush.json":V,"/mods/garden/data/garden/loot_table/blocks/bean_plant.json":Z,"/mods/garden/data/garden/loot_table/blocks/bean_sprout.json":re,"/mods/garden/data/garden/recipe/magic_bean.json":ae,"/mods/garden/data/garden/recipe/wand.json":ue,"/mods/rubies/data/minecraft/tags/block/beacon_base_blocks.json":pe,"/mods/rubies/data/minecraft/tags/block/mineable/pickaxe.json":fe,"/mods/rubies/data/minecraft/tags/block/needs_iron_tool.json":he,"/mods/rubies/data/minecraft/tags/item/beacon_payment_items.json":we,"/mods/rubies/data/minecraft/tags/item/trim_materials.json":Ge,"/mods/rubies/data/rubies/beacon_effect/night_vision.json":je,"/mods/rubies/data/rubies/enchantment/insight.json":Ne,"/mods/rubies/data/rubies/loot_table/blocks/deepslate_ruby_ore.json":Ue,"/mods/rubies/data/rubies/loot_table/blocks/ruby_block.json":Ce,"/mods/rubies/data/rubies/loot_table/blocks/ruby_lamp.json":Xe,"/mods/rubies/data/rubies/loot_table/blocks/ruby_ore.json":Ke,"/mods/rubies/data/rubies/loot_table/chests/shrine.json":Qe,"/mods/rubies/data/rubies/recipe/facet_armor_trim_smithing_template.json":st,"/mods/rubies/data/rubies/recipe/facet_armor_trim_smithing_template_smithing_trim.json":mt,"/mods/rubies/data/rubies/recipe/ruby.json":bt,"/mods/rubies/data/rubies/recipe/ruby_block.json":kt,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_deepslate_ruby_ore.json":Rt,"/mods/rubies/data/rubies/recipe/ruby_from_blasting_ruby_ore.json":Mt,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_deepslate_ruby_ore.json":At,"/mods/rubies/data/rubies/recipe/ruby_from_smelting_ruby_ore.json":Ft,"/mods/rubies/data/rubies/recipe/ruby_lamp.json":er,"/mods/rubies/data/rubies/structure/shrine/altar.json":nr,"/mods/rubies/data/rubies/structure/shrine/path.json":ir,"/mods/rubies/data/rubies/trim_material/ruby.json":dr,"/mods/rubies/data/rubies/trim_pattern/facet.json":gr,"/mods/rubies/data/rubies/villager_profession/jeweler.json":kr,"/mods/rubies/data/rubies/villager_trade/jeweler.json":wr,"/mods/rubies/data/rubies/worldgen/biome_modifier/add_ruby_ore.json":jr,"/mods/rubies/data/rubies/worldgen/configured_feature/ore_ruby.json":zr,"/mods/rubies/data/rubies/worldgen/placed_feature/ore_ruby.json":Lr,"/mods/rubies/data/rubies/worldgen/processor_list/old_stone.json":Mr,"/mods/rubies/data/rubies/worldgen/structure/shrine.json":Yr,"/mods/rubies/data/rubies/worldgen/structure_set/shrines.json":Fr,"/mods/rubies/data/rubies/worldgen/template_pool/shrine/paths.json":Jr,"/mods/rubies/data/rubies/worldgen/template_pool/shrine/start.json":en}),on={...Object.assign({"/mods/garden/assets/garden/sounds.json":tn}),...Object.assign({})},an=Object.assign({"/mods/garden/main.js":rn});function cn(){return Object.entries(nn).sort(([o],[e])=>o<e?-1:1).map(([o,e])=>{const n=o.slice(0,-8),l=Object.fromEntries(Object.entries({...sn,...on}).flatMap(([r,a])=>r.startsWith(n)?[[r.slice(n.length),a]]:[])),t=e.script===void 0?void 0:an[n+e.script];if(e.script!==void 0&&t===void 0)throw new Error(`mod ${e.id}：mod.json 里写了 script: ${e.script}，但文件夹里没有这个文件`);return t===void 0?{manifest:e,files:l}:{manifest:e,files:l,script:t}})}function mn(o,e,n,l){const t=l===null?null:new Set(l.split(",").map(c=>c.trim()).filter(Boolean)),r=new Map,a=(c,s,i)=>{const m=c.manifest,u=String(m?.id??i??"?"),_=s==="installed"&&r.get(u)?.entry.source==="bundled";r.set(u,{pkg:c,entry:{id:u,name:String(m?.name??u),version:String(m?.version??""),description:String(m?.description??""),source:s,...i?{file:i}:{},enabled:!n.has(u),loaded:!1,..._?{overrides:_}:{},...c.script!==void 0?{script:!0}:{}}})};for(const c of o)a(c,"bundled");for(const c of e)a(c.pkg,"installed",c.file);const d=[],b=[];for(const[c,{pkg:s,entry:i}]of[...r].sort(([m],[u])=>m<u?-1:1))if(b.push(i),!(!i.enabled||t&&!t.has(c)))try{k(s.manifest),d.push(s),i.loaded=!0}catch(m){i.error=m.message}return{mods:d,catalog:b}}let y=[];try{y=await w()}catch(o){console.warn("读不了装的 mod（IndexedDB 不可用？）",o)}const{mods:h,catalog:dn}=mn(cn(),y,v(),new URLSearchParams(location.search).get("mods"));G(h);$(dn);try{await P(()=>import("./game-BPxyuewX.js"),__vite__mapDeps([0,1,2]),import.meta.url)}catch(o){console.error(o),ln(o,h.map(e=>e.manifest.id))}function ln(o,e){const n=document.createElement("div");n.id="bootError",n.style.cssText="position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.85);color:#eee;font-family:sans-serif",n.innerHTML=`<div style="max-width:640px;padding:24px;background:#222;border-radius:8px"><h1>游戏没能启动</h1><pre style="white-space:pre-wrap;color:#f88"></pre>
    <p>${e.length?`加载了 ${e.length} 个 mod（${e.join("、")}），可能是其中某个有问题。`:"没有加载 mod。"}</p>
    ${e.length?'<button style="padding:8px 16px;font-size:16px">关掉所有 mod 并重新加载</button>':""}</div>`,n.querySelector("pre").textContent=o.message,n.querySelector("button")?.addEventListener("click",()=>{x(e),location.reload()}),document.body.append(n)}
//# sourceMappingURL=index-CFOKLWCL.js.map
