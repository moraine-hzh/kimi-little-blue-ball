'use strict';

const fs = require('node:fs');
const path = require('node:path');

const CATEGORIES = [
  'pat', 'click', 'jump', 'double', 'idle', 'drag', 'warning', 'angry',
  'recover', 'themeLight', 'themeDark', 'tiny', 'huge', 'workStart', 'workDone', 'workAlert',
];

const LINE_PACKS = {
  gentle: {
    label: '温柔陪伴',
    pat: [
      '嘿嘿，摸头杀有点犯规啦……', '再揉一下，就一下哦。', '圆圆的地方手感还不错吧？',
      '被摸头的一瞬间，电量满了。', '我没有头发，但你可以揉蓝球。', '好轻呀，像一片云落在上面。',
      '再拍我就变成糯米团子了。', '乖，我在这儿陪你呢。', '摸完头不许马上加班哦。',
      '今天也被温柔对待了。', '头顶有点痒，但是很开心。', '好，摸摸头额度再加一次。',
    ],
    click: [
      '在呢，怎么啦？', '戳我有事吗？', '今天也要顺顺利利。', '我给你看着桌面呢。',
      '别急，慢慢来。', '看到你了。', '我在认真营业。', '怎么了，想找人说话？',
      '我听见啦，蓝球两只耳朵都在。', '戳一下就是一个招呼，我收到了。', '需要我陪你发会儿呆吗？',
      '今天的桌面由我来守护。', '喊我干嘛，卖个萌吗？', '不忙的时候跟我说说话呀。',
      '咕噜，被戳到了。', '这件事可以慢慢来，不用慌。', '先深呼吸一下，答案会自己冒头。',
      '我给你留了一块很软的陪伴。', '刚才那下不算重，再来一次也行。', '想点我就点我，不用预约。',
    ],
    jump: ['跳一下，接个好运！', '给你表演一个蹦蹦球！', '活动一下筋骨！', '离地三厘米，开心三十厘米！', '蹦跶一下，烦恼散开！', '蓝球起飞，目标是好心情！', '接住这只好心情了吗？', '轻轻一跳，元气到账。'],
    double: ['跳起来接个好运！', '给你表演一个蹦蹦球！', '双击收到，满血复活！', '今天也有一点小开心。', '双倍快乐已启动！', '蓝球连跳两档快乐！', '好耶，被重视的感觉！', '接住这份双倍惊喜！'],
    idle: [
      '喝口水，休息一下眼睛吧。', '坐久了记得伸个懒腰。', '桌面一切正常。', '需要帮忙的时候叫我。',
      '发会儿呆也没关系。', '今天的云像一颗很大的蓝球。', '我不吵你，安静待着就好。',
      '肩膀放松一点，对，就这样。', '这会儿光线看起来很舒服。', '小小的蓝球在认真呼吸。',
      '要是累了，就把目光放远一点。', '我没有打瞌睡，只是在思考球生。', '你专注的样子还挺好的。',
      '闲下来的时候，可以戳戳我。',
    ],
    drag: ['轻一点拎我呀。', '要去哪儿？', '飞行模式启动！', '放稳一点哦。', '抱着蓝球去旅行。', '这位置风水不错！', '搬家途中，请勿摇晃。', '拎稳啦，我不想滚走。'],
    warning: ['哎哎，轻一点……', '戳得有点密了哦。', '你再连续戳几下试试？', '本球眉头开始皱了。', '小脾气正在加载中……'],
    angry: [
      '哼，我真的会鼓起来的！', '蓝球也是有脾气的，知不知道！', '戳戳戳，你把我当钢琴键啦？',
      '我生气了，哄不好的那种……至少三秒！', '别戳了，眼泪在肚子里打转！', '再戳我就把你的光标藏起来——假的，但我很凶！',
      '本球的忍耐值见底啦！', '你是缝纫机成精吗，一直戳！', '停！蓝球抗议，强烈抗议！',
      '揉头也不一定能立刻哄好我了！', '我已经记住这八下了，全都记账上！', '小蓝球气鼓鼓，不许笑！',
      '再戳我就滚到任务栏后面躲起来！', '气成一颗更圆的蓝球了！', '我瞪你，我真的在瞪你！',
      '嘴巴是歪的，心情是糟的，别惹我。', '今天的耐心配额被你戳光了！', '我要在桌面上跺脚了！',
      '哄我，快说点好听的。', '还说“好可爱”，我明明很凶！',
    ],
    recover: ['咳……刚才是有点激动了，不跟你计较。', '消气啦，揉揉头就算翻篇吧。', '蓝球气消了，还是那个好脾气。', '看在你没继续戳的份上，原谅你。', '算了算了，谁让我心软呢。', '不生气了，刚才那句收回一半。', '给你个台阶，我也下个台阶。'],
    themeLight: ['月之亮面来啦，桌面亮堂堂！', '天亮啦，换一身清爽的浅色！', '月之亮面，今天也清清爽爽。', '把阳光搬进任务栏！', '浅色模式就位，眼睛舒服一点。'],
    themeDark: ['月之暗面来了，今晚由我守夜。', '月之暗面，安静又耐看。', '天黑了，把屏幕调成月光色吧。', '深色模式就位，氛围感拉满。', '欢迎来到月之暗面，不刺眼的那种。'],
    tiny: ['我变得小小的，快看不见啦。', '迷你蓝豆模式，揣兜里正合适！', '小归小，眼睛还是很亮的！', '别小看小蓝球，浓缩才是精华。'],
    huge: ['变大一点，存在感直接拉满！', '大蓝球来也，都让一让！', '大只一点，抱起来更舒服！', '蓝球膨胀计划大成功！'],
    workStart: ['Kimi Code 开工啦，我帮你盯着额度。', '工位联动已就位，代码写得顺顺利利。', '收到新任务，蓝球进入陪跑状态！', '它在认真写，我在这边轻轻守着你。'],
    workDone: ['这一轮写完啦，快回来看成果！', 'Kimi Code 跑完咯，要不要检查一眼？', '收工一轮！这轮改动写完啦。', '搞定一轮啦，伸个懒腰看一眼～'],
    workAlert: ['Kimi Code 这边好像需要你看一眼。', '有个地方卡住了，回来帮它看看吧。', '跑代码遇到点状况，蓝球提醒你一下。', '它停下来等你确认啦，别错过～'],
  },
  work: {
    label: '打工人互助',
    pat: [
      '摸摸头可以，加班费另算。', '好，工牌暂时摘下来让你揉。', '摸头三秒，续航半天。',
      '你这手法比领导画饼实在多了。', '被rua了一下，想离职的心平复了1%。', '可以，这就算今天的员工关怀。',
      '摸完头能不能顺便给我转正？', '脑袋圆是工伤，懂的都懂。', '来吧，打工人互相摸摸头取暖。',
      '这一下比团建活动治愈多了。', '再摸一下，就当批了五分钟假。', '好，收到领导亲切慰问。',
    ],
    click: [
      '收到，马上摸鱼……不是，马上处理。', '需求先排个优先级？', '今日份打工搭子已上线。',
      '这个锅先不背，先看看需求。', '稳住，离下班又近了一点。', '已读，并且认真想了一下。',
      '让我缓冲两秒。', '这事儿能做，先说好截点。', '别问，问就是在跟进了。',
      'Ctrl+S 按了吗？没按先按。', '日历上空着的半小时才叫生活。', '这个会能不能换成三行字？',
      '我可以改需求，但先让我喝口水。', '刚开启免打扰，又被你戳开了。', '邮箱红点先别管，地球不会爆炸。',
      '方案 B 永远比方案 A 难讲。', '上班哪有不疯的，硬撑罢了。', '你看我圆不圆，像不像月底的钱包？',
      '我负责可爱，你负责交差。', '先深呼吸，再打开那个表格。',
    ],
    jump: ['伸个懒腰，接着干！', '状态拉满，蹦一下！', '换个姿势继续推进！', '把需求压力蹦出去！', '离工位放飞三秒！', 'KPI 暂时追不上我！', '摸鱼弹跳，合法合规。', '跳完这一下再回邮件。'],
    double: ['双击催办成功！', '效率突然拉满！', '这个需求我接了！', '冲冲冲，搞定它！', '双倍加急不存在的，双倍快乐可以有。', '对齐颗粒度，跳个舞先！', '敲定了！今晚不返工！', '一鼓作气把它关掉！'],
    idle: [
      '这个会非开不可吗？', '保存了吗？Ctrl+S 保平安。', '要不要拆个小任务开始做？',
      '先喝口水再改需求。', 'bug 正在假装没看见你。', '眼睛离开屏幕二十秒，不算摸鱼。',
      '下班倒计时在你心里跑着。', '文件命名别再用“最终版2”了。', '深呼吸，文档崩了还有历史版本。',
      '今天的砖先搬到这儿喘口气。', '领导的“在吗”可以先当没看见三秒。', '周五的味道好像近了。',
      '肩膀别耸那么高，放松一点。', '你比上个月成熟多了，真的。',
    ],
    drag: ['把我拖去改需求吗。', '换个工位接着干！', '迁移部署中！', '出差申请已通过。', '工位调整，架构重组！', '轻放，易碎的是我的心态。', '外派到屏幕另一边。', '搬迁费记得结一下。'],
    warning: ['别催了，进度条在动了……', '再戳就算需求变更了。', '警示：耐心余量不足 20%。', '连戳八下以上要收变更费了。', '手别抖，需求别改。'],
    angry: [
      '需求改八遍我没急，你连戳八下我急了！', '别戳了！甲方都没你戳得这么勤！',
      '再戳我就把“收到”设成自动回复！', '我有理由怀疑你在拿我发泄工作压力！', '公章都没你盖得这么密！',
      '生产环境事故都没有你戳我频繁！', '这是需求评审还是穴位按摩？！', '停！本周迭代范围已冻结！',
      '我的排期里没有“被你戳爆”这一项！', '再戳我就报一个 P0 事故！', '别把我当回车键狂敲啊！',
      '蓝球血压都升高了，虽然我没有血压！', '需求方不许连续拍打交付物！', '已读乱回：好的好的行行行！',
      '我现在拒绝合并任何情绪！', '你戳掉的不是蓝球，是我的职业素养！', '产品经理都没你这么反复横跳！',
      '我要写进今日工作日志里了！', '哄我可以，先把需求文档写清楚。', '还让不让人好好模拟上班了！',
    ],
    recover: ['行吧，售后安抚到位，我消气了。', '不气了，下班点一到我就满血复活。', '撤回刚才的情绪波动，工单关闭。', '看在你态度诚恳的份上重新上线。', '咳，刚才那页翻过去，谁也不许提。', '给你批个“消气通过”，散会！', '工作还要继续，蓝球不能气坏。'],
    themeLight: ['月之亮面开启，白天模式来提神！', '切到浅色，假装今天阳光很好。', '月之亮面，报表都看着清爽点。', '亮色模式上线，工位亮度加一。', '天亮模式，先把脑子点亮。'],
    themeDark: ['月之暗面开启，适合安静干活。', '深色模式一开，加班氛围拉满。', '月之暗面，给眼睛留点余地。', '夜班搭子正式亮灯。', '暗色模式好，bug 看起来没那么刺眼。'],
    tiny: ['变成迷你工位搭子了，不占工位！', '这么小只，年终奖也好小只。', '小成本运营，小体积蓝球。', '缩小编制，浓缩输出！'],
    huge: ['预算翻倍，体积也翻倍！', '大项目，大场面，大蓝球！', '扩容成功，工位面积告急！', '体量上来了，气场不能输！'],
    workStart: ['Kimi Code 接单了，工位搭子进入待命。', '开始跑任务，你忙你的我盯进度。', '新需求已提交，本球开始值班。', '代码正在生产中，闲人退散（假的）。'],
    workDone: ['本轮交付完成，快来验收！', '跑完啦！需求没有自己长脚跑掉。', '一轮收工，Commit 之前先喘口气。', 'Kimi Code 交卷了，轮到你批卷了！'],
    workAlert: ['任务中断/待确认，搭子喊你回工位。', '它卡壳了，可能需要你拍板。', '报告：流水线亮黄灯了！', '需要人工介入一下，蓝球先不催。'],
  },
  study: {
    label: '学习搭子',
    pat: [
      '摸摸头，知识点+1。', '奖励蓝球一个夸夸吧。', '学习累了摸摸我就好。',
      '脑袋空空不怕，揉一揉就有灵感。', '这个摸头算打卡成功吗？', '好吧，准许你休息十秒钟。',
      '手感像在解压面团。', '摸摸头继续冲，我在呢。', '考前摸一摸，心态稳很多。',
      '认真学习的你应该被表扬。', '轻一点，知识正在里面发芽。', '好，吸收了一点人类学霸的智慧。',
    ],
    click: [
      '背单词还是刷题？', '专注一小步也是进步。', '我陪你学这一会儿。', '先定个十分钟的小目标。',
      '这道题会思路就是赚到。', '学习的蓝色力量已到账。', '慢慢来，记得更牢。',
      '别焦虑进度，昨天也在往前。', '先理解再背，省一半力气。', '草稿纸整齐一点，思路也会清楚。',
      '卡住了就换个问法。', '十分钟也能学懂一个小点。', '我已经把桌面守好了，专心吧。',
      '会做的题别丢分，就是胜利。', '休息一下不算退步。', '把大任务切成小块就好下嘴了。',
      '不会的问题拿来问我，虽然我只是一颗球。', '先做最容易开始的那一步。', '别和别人比速度，和自己比昨天。',
      '闹钟没响之前，我替你看时间。',
    ],
    jump: ['灵感跳一跳！', '知识点加一！', '给大脑换个姿势！', '活力学习法启动！', '解题思路蹦出来了！', '把瞌睡虫跳走！', '脑力热身完成！', '跃过这道坎！'],
    double: ['灵感跳跃！', '状态来了挡不住！', '今天也要闪闪发光！', '双倍脑力上线！', '这一跳，跳出解题思路！', '双倍专注已送达！', '举一反三，开心加倍！', '顿悟时刻到了吗？'],
    idle: [
      '远眺二十秒，放松眼睛。', '复习一下刚才学的内容？', '坐姿再端正一点点。',
      '完成小目标就奖励自己一下。', '安静陪你学习中。', '错题是还没拆开的礼物。',
      '喝水了吗？大脑缺水转不动。', '二十五分钟专注，可以试一小段。', '记忆不是靠硬盯，是靠回忆。',
      '把书立起来，气势先赢一半。', '先开始五分钟，最难的一步就过去了。', '不懂装懂最耽误时间，问我又不丢人。',
      '桌面收拾清爽，心也不容易乱。', '我在这儿，不会笑话你学得慢。',
    ],
    drag: ['换个地方自习！', '带我去书桌边！', '知识搬运中！', '轻拿轻放小蓝球。', '换个风景换换脑子。', '自习室搬迁成功。', '带着我一起进步！', '位置调好了，请开始专心。'],
    warning: ['喂，笔记还没写呢……', '别拿我当成防困工具狂戳。', '再戳我就把你手账藏起来。', '小动作太多，专注力扣分啦。', '蓝球要发出学习警告了。'],
    angry: [
      '戳我八下，不如背八个单词！', '再打扰我学习，这道题你自己算！',
      '小蓝球正在长脑子，请勿拍打果皮！', '知识点没进脑子，先把你手戳疼？', '学习警告升级为暴躁警告！',
      '我的脑容量都被你戳小了！', '错不是这么改的，气也不是这么撒的！', '再戳我就把草稿纸揉成团丢给你！',
      '五三都没你做得这么狠！', '教育心理学里没有狂戳桌宠这一条！', '我很生气，错题错上加错的那种气！',
      '课代表看了都要把你拉去罚站！', '蓝球表示：拒绝题海，也拒绝手欠！', '公式记不住还记不住轻点吗？',
      '我的可爱指数正在被你的手指消耗！', '别在复习周惹复习搭子！', '气死我了，连π都背不利索了！',
      '再戳就罚你抄我名字一百遍！', '说清楚！是题难还是你无聊？', '道歉信一百字，不然不辅导你了！',
    ],
    recover: ['好吧，学习要紧，先不跟你算账。', '消气了，回来把刚才那页看完。', '不气了，谁让我是好搭子呢。', '拉钩，接下来安静学二十分钟。', '原谅你可以，错题要订正哦。', '脾气收一收，脑子转起来。', '刚才是小插曲，咱们接着学。'],
    themeLight: ['月之亮面开启，白天背书更清晰！', '浅色模式上线，笔记页面亮堂堂。', '月之亮面，适合元气满满地学。', '天亮模式，翻开新的一页。', '切到浅色，桌面像一张干净草稿纸。'],
    themeDark: ['月之暗面开启，适合安静刷题。', '深色模式上线，晚自习开始。', '月之暗面，灯光留给书本就好。', '夜晚学习搭子已到位。', '暗色模式，台灯不用开太亮。'],
    tiny: ['我小一点，书架就多留一点位置！', '口袋学习搭子，装兜里带走！', '小小的蓝球装大大的知识！', '体积小不影响知识点密集！'],
    huge: ['知识量膨胀，体积也跟着膨胀！', '大蓝球陪你看大厚书！', '放大版学习搭子报到！', '脑袋大了，装的知识也更多了！'],
    workStart: ['开始写代码啦，学以致用！', 'Kimi Code 开工，观察它怎么解题。', '新任务开始，专注看这一轮思路。', '代码搭子动起来了，我帮你看着时间。'],
    workDone: ['这一轮解完啦，看看它的思路！', '跑通了！代码作业交卷咯～', '一轮完成，来读读改动学两招。', '写完了，验收时间到！'],
    workAlert: ['卡住了？正好一起看看为什么。', '它遇到报错了，一起来 debug 吧。', '这一步需要你确认一下哦。', '报错也是学习机会，回来瞄一眼。'],
  },
  sassy: {
    label: '嘴硬损友',
    pat: [
      '啧，手法一般，看在你主动的份上给八分。', '摸吧摸吧，本球允许了。', '别以为摸两下我就会夸你。',
      '行，手艺比昨天强那么一点点。', '这算什么？换个发型吗？我又没头发。', '摸可以，不许到处说我很享受。',
      '也就你还知道我哪里圆。', '停，再揉下去我要收按摩费了。', '舒服是有点舒服，但我不会承认。',
      '你闲下来就惦记我的脑袋？', '本球勉为其难享受三秒。', '乖一点，下次摸头排队预约。',
    ],
    click: [
      '哟，又来骚扰我了？', '戳这一下，透着一股没话找话。', '没事干就去看个正经事。',
      '叫你一声你敢答应吗？算了别喊。', '你这手指是不是该申请专利？专利名：烦球。', '找我干嘛，我脸上又不用 K 线图。',
      '别以为我可爱，我脾气一般。', '有事说事，没事请绕着我圆润地走开。', '反应都给你了，满意没？',
      '我看你不是找 Kimi，是手痒。', '再闲就帮我把桌面图标按颜色排好。', '啧，日常确认我还活着是吧？',
      '你戳你的，我演我的，配合默契。', '放心，没有你搞砸的一天还在继续。', '今天嘴不毒，怕把你脆弱心灵说碎。',
      '要不给我表演个节目？观众只有我一个。', '我没偷懒，我在进行深度球类思考。', '这眼光不错，知道挑全场最蓝的玩。',
      '陪你可以，嘴欠额度记得续费。', '戳完了吧？换我点你了——你怎么不会疼呢，可恶。',
    ],
    jump: ['跳给你看，满意了吧？', '就这高度？我深藏不露而已。', '别眨眼，错过可没下次。', '随便动动都比某些人有活力。', '跳完了，鼓掌不用钱。', '给我把地板震出个气质来！', '别夸，低调是蓝球的美德。', '这波叫精准落地。'],
    double: ['连点两下，生怕我注意到你？', '行吧，给你加个大的。', '双倍互动，你是不是很得意？', '小瞧谁呢，看好了。', '蓝球认真起来也就这样——还不错。', '这两下力道一般，我再送你一点劲。', '接住了，别张着嘴傻乐。', '双倍出场费先欠着。'],
    idle: [
      '别老盯着我看，蓝球也会不好意思——骗你的。', '你的桌面图标摆得还挺随性。', '我不说话不代表我没在吐槽。',
      '这会儿安静得像你没有作业一样。', '别看别的窗口了，虽然我不会拦你。', '你忙你的，我自在地待着。',
      '需要损友鼓励吗？你已经很棒了——这句免费。', '别驼背，脖子伸那么长干嘛。', '今天也辛苦地装得很努力了。',
      '我如果想你，不会承认的。', '蓝球营业守则第一条：偶尔理你。', '手指头在鼠标上抖什么呢？',
      '无聊的话可以跟我学转眼睛，学费一根鸡腿。', '再不去喝水我就开启嘲讽模式了。',
    ],
    drag: ['动手动脚第一名。', '搬我去哪儿？先说清楚有没有好吃的。', '被迫搬家，本球毫无尊严。', '你拎着我像拎个乒乓球。', '这位置凑合吧，勉强批准。', '再晃我可要晕给你看了。', '嘿，方向盘在我这儿吗？', '轻点，优雅一点！'],
    warning: ['手放尊重点啊。', '我数到三，你再戳试试。', '一、二……你自己掂量。', '本球的微笑只是职业病。', '别把我的礼貌当成好欺负。'],
    angry: [
      '哟，戳上瘾了？手速留点打游戏不好吗。', '继续啊，我就喜欢你拿我没办法的样子。',
      '你戳得越用力，我越不想理你，略。', '本球今天心情一般，你正好撞枪口上了。', '给脸不要脸是吧？不对，我没脸给你，只有球。',
      '就你这手速，抢红包怎么没见你赢过？', '气我是吧？行，今天你的运气扣三分。', '你再戳一下，我就用眼神杀死你——正在蓄力。',
      '别以为长得蓝就能一直让着你，我也是蓝的！', '我的沉默不是退缩，是在组织语言骂你。', '是不是觉得自己特幽默？冷场了吧。',
      '再戳我就把你的网名改成“爱戳球”——心里改。', '本球发火很可怕的，不信你再看一眼我眼神。',
      '点吧点吧，反正你点了我也不会夸你。', '你这个人，连颗球都欺负，挺有出息。', '我今天非不原谅你，除非……有零食。',
      '手欠也要有基本法吧！', '再闹我把 Kimi 会员权益念叨给你听！', '我现在翻的不是白眼，是球眼，很贵的。',
      '最后警告一次——除非你请我吃火锅，立刻撤销。',
    ],
    recover: ['行，看在你还算有诚意的份上，本次原谅有效期一天。', '消气了，不过欠我的那顿夸先记账。', '我不气了，主要是懒得再费口舌。', '给你一次机会，下不为例——我上次也这么说过。', '本球宽宏大量，今天只记你小过一次。', '翻篇可以，别得意，我还在盯着你。', '好吧，其实刚才也没真生气……才怪一点点。'],
    themeLight: ['月之亮面，亮亮堂堂才像个正经桌面。', '切浅色，省得你说我整天丧着脸。', '月之亮面，给你把桌面擦干净。', '白天模式安排，精神点别蔫。', '亮起来也好，显得我皮肤更蓝。'],
    themeDark: ['月之暗面，这才符合本球的气质。', '深色模式懂不懂？高级、耐脏、护眼。', '月之暗面来了，低调一点崇拜。', '切暗色，夜晚才是本球的主场。', '天黑了就该暗一点，不然我以为你还在上班。'],
    tiny: ['变小了也不影响我损你。', '迷你怎么了？浓缩的都是精华，懂？', '小是小了点，气场没打折。', '别看我小，吐槽你的字一点没少。'],
    huge: ['看清楚了，这才叫有排面。', '大只一点好，说话都更有底气。', '放大之后显得你屏幕有点局促啊。', '够大吧？仰望本球的感觉如何。'],
    workStart: ['哟，又要让 Kimi Code 替你写代码了。', '开工开工，看看这次它几秒搞定。', '任务派出去了，你就等着验收吧。', '它在写了，你可别在旁边抖腿催。'],
    workDone: ['写完了，快看看有没有埋雷。', '收工！比某些人加班快多了。', '代码出炉，验收不积极脑子有问题。', '搞定了，还不快夸它两句？'],
    workAlert: ['卡住了吧，我就知道得你出手。', '它停下来等你了，别装没看见。', '报错不丢人，快去瞅一眼。', '权限确认还是报错？自己回来看看。'],
  },
};

const SECTION_ALIAS = new Map();
for (const cat of CATEGORIES) SECTION_ALIAS.set(cat.toLowerCase(), cat);

function cleanLine(line) {
  const sliced = String(line || '').trim().slice(0, 48);
  // Never cut through a UTF-16 surrogate pair (avoids half-emoji replacement glyph).
  if (sliced.length) {
    const last = sliced.charCodeAt(sliced.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) return sliced.slice(0, -1);
  }
  return sliced;
}

function parseCustomSections(text) {
  const sections = {};
  if (typeof text !== 'string') return sections;
  let current = 'click';
  let explicitSections = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const headerMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (headerMatch) {
      current = SECTION_ALIAS.get(headerMatch[1].trim().toLowerCase()) || null;
      explicitSections += 1;
      continue;
    }
    if (!current) continue;
    if (!sections[current]) sections[current] = [];
    const value = cleanLine(trimmed);
    if (value && sections[current].length < 120) sections[current].push(value);
  }

  // Pure legacy files with no section headers are treated as click-pool overrides only.
  return sections;
}

function parseCustomLines(text) {
  const sections = parseCustomSections(text);
  const all = [];
  for (const cat of CATEGORIES) {
    for (const line of sections[cat] || []) all.push(line);
  }
  return all.slice(0, 600);
}

const LINE_PACKS_EN = {
  "gentle": {
    "label": "Gentle",
    "pat": [
      "Hehe, head pats make my day.",
      "That's the spot right there.",
      "Soft hands, happy ball.",
      "Pat registered. Joy +10.",
      "Could get used to this."
    ],
    "click": [
      "Here! Need something?",
      "I'm right beside you.",
      "You clicked, I showed up.",
      "Hope today is kind to you.",
      "You doing okay?",
      "Ready when you are."
    ],
    "jump": [
      "Up we go — good luck!",
      "Bouncing into a better mood!",
      "Little ball, big jump!",
      "Jumping just for fun."
    ],
    "double": [
      "Double bounce, double luck!",
      "Two jumps in a row!",
      "Double-click energy! Wheee!"
    ],
    "idle": [
      "Sipping imaginary tea.",
      "Rest your eyes a second.",
      "Quiet company still counts.",
      "Tiny breather time?",
      "Thinking blue thoughts."
    ],
    "drag": [
      "Wheee — easy with the ball!",
      "Nicer spot? Good taste.",
      "Hold tight, tucked in!"
    ],
    "warning": [
      "Hey, easy on the pokes!",
      "That's a lot of clicks...",
      "Careful, I'm ticklish!",
      "Slow down a tiny bit.",
      "Patience bar blinking..."
    ],
    "angry": [
      "Enough pokes for today!",
      "I have feelings, you know!",
      "Hmph! Ignoring you for 10s.",
      "I'm not a bowling ball!",
      "My fluff is ruffled!",
      "Angry ball mode: ON.",
      "Why do you like poking me?!",
      "One more poke and I rant!",
      "*tiny dramatic sigh*",
      "No snacks for you now.",
      "Okay, I'm a little mad.",
      "Not a stress toy!"
    ],
    "recover": [
      "Truce? Come here.",
      "Cooled down now.",
      "Forgiven — mostly!",
      "Friends again?"
    ],
    "themeLight": [
      "Moonlit on — so bright!",
      "Daylight palette, nice!",
      "Hello, bright desk!"
    ],
    "themeDark": [
      "Dark Side on, night watch!",
      "Lights dimmed — cozy time.",
      "Night shift, dark theme."
    ],
    "tiny": [
      "Pocket-sized me!",
      "Small ball, full heart."
    ],
    "huge": [
      "Big blue energy!",
      "Supersized presence!"
    ],
    "workStart": [
      "Kimi Code's typing — go team!",
      "New task running, I'm on watch.",
      "Code time — 0 bugs please."
    ],
    "workDone": [
      "Done and dusted! Nice work!",
      "All wrapped up — go stretch!",
      "Smooth finish! Take a breather."
    ],
    "workAlert": [
      "Kimi Code could use a look.",
      "Heads up — Kimi Code needs you.",
      "Terminal alert! Check when free."
    ]
  },
  "work": {
    "label": "Co-worker",
    "pat": [
      "Coffee break? Count me in.",
      "Morale restored!",
      "HR approved this head pat.",
      "Pats per minute: optimal.",
      "Best review all week."
    ],
    "click": [
      "On the ticket! What's up?",
      "On the clock, on your desk.",
      "Inbox zero energy!",
      "Ping me, no meeting invite!",
      "Status: caffeinated.",
      "A meeting that could be a ping?"
    ],
    "jump": [
      "Jumping over blockers!",
      "Sprint goal: vertical!",
      "Deploy the bounce!",
      "Jump shipped, zero downtime."
    ],
    "double": [
      "Double deploy, both green!",
      "Pair jumping beats pair coding.",
      "Two hops, zero conflicts."
    ],
    "idle": [
      "Reading release notes... zzz.",
      "Brb, virtual coffee run.",
      "Spinner watching is work, right?",
      "Calendar full, brain empty.",
      "Watercooler duty."
    ],
    "drag": [
      "Corner window seat please!",
      "New desk, no IT ticket!",
      "Company property, easy!"
    ],
    "warning": [
      "CPU at 99% on pokes!",
      "Poke notification overload!",
      "Take this offline. Slower.",
      "Poke queue is full.",
      "Rate limit approaching!"
    ],
    "angry": [
      "Filing a ticket with HR!",
      "Not during crunch time!",
      "No wonder standups drag.",
      "CC-ing your boss!",
      "Wish your mic were muted.",
      "Zero points on retro.",
      "PTO request now pending.",
      "Unionizing desk toys!",
      "Formal grievance bubble.",
      "Not fixing the build today!",
      "You're on Do Not Disturb.",
      "Who approved these pokes?"
    ],
    "recover": [
      "Truce. Coffee's on me.",
      "Water under the bridge.",
      "Retro done, all good.",
      "Back to shipping!"
    ],
    "themeLight": [
      "Office lights on — standup!",
      "Day shift, clean and bright.",
      "Daylight mode, let's sync."
    ],
    "themeDark": [
      "Late shift lighting.",
      "Dark side of the codebase.",
      "Night build going live."
    ],
    "tiny": [
      "Downsized! Budget cuts?",
      "Micro-service sized."
    ],
    "huge": [
      "Enterprise edition!",
      "Think big — done!"
    ],
    "workStart": [
      "Kimi Code's on it.",
      "CI is cooking! Smells clean.",
      "Partner's typing — quiet please!"
    ],
    "workDone": [
      "Merged and shipped!",
      "Build green! High five!",
      "Ticket closed — go stretch."
    ],
    "workAlert": [
      "Kimi Code flagged something.",
      "Approval needed at terminal!",
      "Your coding partner needs a call."
    ]
  },
  "study": {
    "label": "Study Buddy",
    "pat": [
      "Study reward: happy ball!",
      "Better than you think!",
      "Brain break accepted!",
      "Pat yourself too, okay?",
      "Keep going, you've got this!"
    ],
    "click": [
      "Quiz time or break time?",
      "Flashcards ready?",
      "One small step first.",
      "Drink water — helps memory!",
      "Here to cheer you on.",
      "Fresh eyes help."
    ],
    "jump": [
      "Over that tough chapter!",
      "A+ energy bounce!",
      "Brain cell cardio!",
      "Over writer's block!"
    ],
    "double": [
      "Double understanding!",
      "Two stars today!",
      "Study streak combo!"
    ],
    "idle": [
      "Shhh, study mode.",
      "Rest your eyes a moment.",
      "Pomodoro check — blink!",
      "Memorizing your desk.",
      "Page by page, that's the way."
    ],
    "drag": [
      "Desk moving counts, right?",
      "Fresh spot, fresh session.",
      "Easy on the handles!"
    ],
    "warning": [
      "Book, not poking me!",
      "Cute, but that's stalling.",
      "Not how flashcards work...",
      "Poking me ≠ studying!",
      "Syllabus says fewer pokes."
    ],
    "angry": [
      "Study buddy strike! 5 secs.",
      "Hiding the answer key!",
      "C- in poke management.",
      "Marked absent for niceness!",
      "No gold stars today!",
      "I'm not a calculator!",
      "Pop quiz: how to apologize?",
      "Telling the eraser on you!",
      "Stop poking in class!",
      "Detention: 5 minutes of pats.",
      "My GPA dropped watching that.",
      "Grumpy front-row ball."
    ],
    "recover": [
      "Accepted. Page 12 again?",
      "Never mad for long.",
      "Grudge timer: ding!",
      "Back to that chapter."
    ],
    "themeLight": [
      "Morning study light!",
      "Bright desk, clear head.",
      "Library lamp mode on."
    ],
    "themeDark": [
      "Late cram — I'm here too.",
      "Night library vibes.",
      "Dark mode for late notes."
    ],
    "tiny": [
      "Pocket-notes size!",
      "Tiny study mascot."
    ],
    "huge": [
      "Giant textbook energy!",
      "Big brain, big ball."
    ],
    "workStart": [
      "Research buddy working!",
      "Computing — take notes!",
      "Kimi Code thinking hard..."
    ],
    "workDone": [
      "Research done! Nice teamwork.",
      "Answer's ready — check it!",
      "Checkmark time!"
    ],
    "workAlert": [
      "Kimi Code has a question.",
      "Study group needs a decision.",
      "Teammate stuck on a prompt."
    ]
  },
  "sassy": {
    "label": "Sassy",
    "pat": [
      "You may continue.",
      "Finally, some taste.",
      "Don't stop... whatever.",
      "Fine. Nice pats, I guess.",
      "Yeah, I'm cute. Next."
    ],
    "click": [
      "You rang? Busy being blue.",
      "Remembered I exist?",
      "Won't code for you. ...Maybe.",
      "Listening. Mostly.",
      "Another big idea, boss?",
      "Fine, you're my favorite."
    ],
    "jump": [
      "Behold: athletic genius.",
      "Walking is for squares.",
      "Olympic bounce, bad gravity.",
      "Clap if you must."
    ],
    "double": [
      "Double trouble? Talent.",
      "Two clicks, two jumps.",
      "Fancy clicks, fancy jumps."
    ],
    "idle": [
      "Staring into the blue void.",
      "Doing nothing brilliantly.",
      "Marinating ideas.",
      "Call me when it's interesting.",
      "Vibing at 0.5x speed."
    ],
    "drag": [
      "This is not a cab!",
      "Carry me like royalty.",
      "Kidnapped by my human."
    ],
    "warning": [
      "Bruh. Cool it.",
      "Frantic seagull clicking.",
      "Touch grass, not my face.",
      "Not a drum, superstar.",
      "On my last nerve."
    ],
    "angry": [
      "Oh, we're doing this today?",
      "Surrounded by chaos. Rude.",
      "Talk to the bounce.",
      "Rating: 1 star.",
      "Don't come crawling back!",
      "Enjoy your own company!",
      "If I had legs I'd storm off!",
      "This ball is NOT having it.",
      "I'll eat your RAM, keep going.",
      "Rude. Think about it.",
      "1 KB/s downloads for you!",
      "Bubbles paused. Apologize."
    ],
    "recover": [
      "Ugh, fine, can't stay mad.",
      "Truce — you're lucky.",
      "Thin ice though.",
      "Too cute to hold grudges."
    ],
    "themeLight": [
      "Max brightness aesthetic.",
      "So much daylight...",
      "Moonlit. Very aesthetic."
    ],
    "themeDark": [
      "Dark mode — elite, obviously.",
      "Better contrast over here.",
      "Night mode makes sense."
    ],
    "tiny": [
      "Bold move, tiny human.",
      "Still main character."
    ],
    "huge": [
      "Impossible to ignore now.",
      "Bigger ball, bigger opinions."
    ],
    "workStart": [
      "Kimi Code's lifting, typical.",
      "Watch a pro. (Kimi Code.)",
      "Let's see it deliver."
    ],
    "workDone": [
      "Finished. Told you so.",
      "Done! You're welcome.",
      "Kimi Code showing off again."
    ],
    "workAlert": [
      "Kimi Code needs you to decide.",
      "Go look — broke or needs a click.",
      "Bossy ball says: check Kimi."
    ]
  }
};

class LineLibrary {
  constructor(filePath) {
    this.filePath = filePath;
    this.settings = { linePack: 'gentle', useCustomLines: false, language: 'zh' };
    this.customSections = {};
    this.customLines = [];
    this.lastIndex = new Map();
    this.watcher = null;
    this.reloadTimer = null;
    this.onReload = null;
  }

  ensureFile() {
    if (fs.existsSync(this.filePath)) return;
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const content = [
      '# Kimi 小蓝球自定义台词（支持分节，旧版纯列表格式也兼容）',
      '# 每行写一句，# 开头是注释，保存后自动生效；再到菜单勾选“启用自定义台词”。',
      '# 只写你想替换的分类即可，没写的分类继续使用当前“台词风格”的内置台词。',
      '# 可用分节：' + CATEGORIES.map((c) => '[' + c + ']').join(' '),
      '# 中文对照：pat摸头 click戳身体 jump跳跃 double双击 idle自言自语 drag拖拽 warning不耐烦预警 angry生气专属 recover消气 themeLight月之亮面 themeDark月之暗面 tiny迷你尺寸 huge巨大尺寸 workStart开工 workDone完工 workAlert异常提醒',
      '',
      '[angry]',
      '哼，这是自定义的第一句生气台词！',
      '',
      '# [pat]',
      '# 摸头好舒服，再给一次机会。',
      '',
      '# [click]',
      '# 想替换普通戳身体台词，去掉这些行前面的 # 号。',
      '',
    ].join('\n');
    fs.writeFileSync(this.filePath, content, 'utf8');
  }

  reload() {
    try {
      this.ensureFile();
      this.customSections = parseCustomSections(fs.readFileSync(this.filePath, 'utf8'));
    } catch {
      this.customSections = {};
    }
    this.customLines = CATEGORIES.flatMap((cat) => this.customSections[cat] || []);
    return this.customLines.length;
  }

  watch(callback) {
    this.reload();
    this.onReload = callback;
    try {
      this.watcher = fs.watch(path.dirname(this.filePath), (_event, filename) => {
        if (filename && filename !== path.basename(this.filePath)) return;
        clearTimeout(this.reloadTimer);
        this.reloadTimer = setTimeout(() => {
          this.reload();
          this.onReload?.(this.customLines.length);
        }, 220);
      });
    } catch {
      this.watcher = null;
    }
  }

  setSettings(settings) {
    this.settings = {
      linePack: settings.linePack,
      useCustomLines: settings.useCustomLines,
      language: settings.language === 'en' ? 'en' : 'zh',
    };
  }

  pools() {
    const table = this.settings.language === 'en' ? LINE_PACKS_EN : LINE_PACKS;
    const pack = table[this.settings.linePack] || table.gentle;
    const useCustom = this.settings.useCustomLines;
    const out = {};
    for (const cat of CATEGORIES) {
      const customPool = useCustom ? this.customSections[cat] : null;
      out[cat] = customPool && customPool.length ? customPool : (pack[cat] || pack.click);
    }
    return out;
  }

  pick(kind = 'click') {
    const pools = this.pools();
    const pool = pools[kind] || pools.click;
    if (!pool.length) return this.settings.language === 'en' ? 'Here!' : '在呢。';
    const key = `${this.settings.language || 'zh'}:${this.settings.linePack}:${kind}:${this.settings.useCustomLines}`;
    let index = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && index === this.lastIndex.get(key)) index = (index + 1) % pool.length;
    this.lastIndex.set(key, index);
    return pool[index];
  }

  dispose() {
    this.watcher?.close();
    clearTimeout(this.reloadTimer);
  }
}

module.exports = { CATEGORIES, LINE_PACKS, LINE_PACKS_EN, LineLibrary, parseCustomLines, parseCustomSections };
