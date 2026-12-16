(function (root) {
  'use strict';
  // 课程目录保存稳定元数据；定量课程通过 topic 绑定算法生成器，其余课程使用学科题库。
  const SUBJECTS = {
    math: '数学', physics: '物理', cs: '计算机', software: '软件工程', ai: '人工智能',
    communication: '通信工程', electrical: '电气工程', mechanical: '机械工程',
    transport: '交通运输', civil: '土木工程', chemistry: '化学',
    engineering: '工程', management: '管理', economics: '经济学', finance: '金融学',
    accounting: '会计学', english: '英语', humanities: '人文', law: '法学', sports: '体育', general: '通识'
  };
  const COURSES = [
    { id: 'calc1', name: '高等数学A（上）', subject: 'math', topic: 'calculus', credits: 5, term: 1, background: 'common', description: '极限、导数与积分，一门需要持续投入的基础课。' },
    { id: 'english1', name: '大学英语I', subject: 'english', credits: 3, term: 1, background: 'common', description: '听说读写综合训练，课堂互动比高中多。' },
    { id: 'ethics', name: '思想道德与法治', subject: 'humanities', credits: 3, term: 1, background: 'common', description: '从校园生活讲到社会规范，考核以理解和表达为主。' },
    { id: 'pe1', name: '体育I', subject: 'sports', credits: 1, term: 1, background: 'common', description: '体能与项目练习，期末有统一的体测要求。' },
    { id: 'introCs', name: '程序设计基础', subject: 'cs', topic: 'binary', credits: 4, term: 1, background: 'information', description: '从变量和分支写到函数，第一次把想法变成程序。' },
    { id: 'drawing', name: '工程制图基础', subject: 'engineering', credits: 3, term: 1, background: 'engineering', description: '三视图、剖视图和尺寸标注，图纸是工程师的语言。' },
    { id: 'engineeringChemistry', name: '工科化学', subject: 'chemistry', credits: 2, term: 1, background: 'engineering', description: '物质组成、反应与平衡，为材料和环境类课程打底。' },
    { id: 'managementIntro', name: '管理学原理', subject: 'management', credits: 3, term: 1, background: 'management', description: '计划、组织、领导和控制，理解组织如何运转。' },

    { id: 'calc2', name: '高等数学A（下）', subject: 'math', topic: 'calculus', credits: 5, term: 2, background: 'common', description: '多元函数、重积分与级数，计算量明显上来。' },
    { id: 'linearAlgebra', name: '线性代数', subject: 'math', topic: 'linear', credits: 3, term: 2, background: 'common', description: '矩阵、向量空间与线性变换，很多专业课的地基。' },
    { id: 'physics1', name: '大学物理I', subject: 'physics', topic: 'mechanics', credits: 4, term: 2, background: 'common', description: '力学与热学，用微积分描述自然界的运动。' },
    { id: 'english2', name: '大学英语II', subject: 'english', credits: 3, term: 2, background: 'common', description: '长篇阅读与学术写作入门，开始积累专业词汇。' },
    { id: 'modernHistory', name: '中国近现代史纲要', subject: 'humanities', credits: 3, term: 2, background: 'common', description: '从近代变局读到现代中国，重视时间线与因果关系。' },
    { id: 'dataStructures', name: '数据结构', subject: 'cs', topic: 'complexity', credits: 4, term: 2, background: 'information', description: '线性表、树、图与查找排序，写代码前先想清楚结构。' },
    { id: 'mechanics', name: '理论力学', subject: 'mechanical', topic: 'mechanics', credits: 4, term: 2, background: 'engineering', description: '静力学与运动学，受力分析要一步一步来。' },
    { id: 'microEconomics', name: '微观经济学', subject: 'economics', topic: 'economics', credits: 3, term: 2, background: 'management', description: '从供需和边际分析出发，理解个体如何做选择。' },

    { id: 'probability', name: '概率论与数理统计', subject: 'math', topic: 'probability', credits: 4, term: 3, background: 'common', description: '随机变量、分布与参数估计，考试很看重计算。' },
    { id: 'physics2', name: '大学物理II', subject: 'physics', topic: 'circuits', credits: 4, term: 3, background: 'common', description: '电磁学与光学，实验和理论需要互相印证。' },
    { id: 'english3', name: '大学英语III', subject: 'english', credits: 3, term: 3, background: 'common', description: '学术听力与小组展示，开始训练公开表达。' },
    { id: 'marxism', name: '马克思主义基本原理', subject: 'humanities', credits: 3, term: 3, background: 'common', description: '概念多、体系强，适合按专题整理笔记。' },
    { id: 'algorithms', name: '算法设计与分析', subject: 'cs', topic: 'complexity', credits: 4, term: 3, background: 'information', description: '分治、动态规划与贪心，复杂度分析贯穿全程。' },
    { id: 'materials', name: '材料力学', subject: 'civil', topic: 'stress', credits: 4, term: 3, background: 'engineering', description: '应力、应变与强度校核，公式背后是工程安全。' },
    { id: 'accounting', name: '会计学原理', subject: 'accounting', topic: 'accounting', credits: 3, term: 3, background: 'management', description: '借贷记账与报表阅读，数字要能对上。' },

    { id: 'numerical', name: '数值分析', subject: 'math', topic: 'numerical', credits: 3, term: 4, background: 'common', description: '用计算机求解数学问题，误差分析比结果更重要。' },
    { id: 'physicsLab', name: '大学物理实验', subject: 'physics', topic: 'measurement', credits: 2, term: 4, background: 'common', description: '测量、记录与误差处理，实验报告占很大比重。' },
    { id: 'english4', name: '大学英语IV', subject: 'english', credits: 3, term: 4, background: 'common', description: '学术阅读与论文摘要，开始接触英文文献。' },
    { id: 'maoism', name: '毛泽东思想和中国特色社会主义理论体系概论', subject: 'humanities', credits: 3, term: 4, background: 'common', description: '理论联系实际，课堂讨论和材料分析较多。' },
    { id: 'operatingSystems', name: '操作系统', subject: 'cs', credits: 4, term: 4, background: 'information', description: '进程、内存、文件与调度，理解程序如何真正运行。' },
    { id: 'structural', name: '结构力学', subject: 'civil', topic: 'stress', credits: 4, term: 4, background: 'engineering', description: '从静定到超静定结构，弯矩图是绕不开的基本功。' },
    { id: 'marketing', name: '市场营销学', subject: 'management', credits: 3, term: 4, background: 'management', description: '市场细分、定位与营销组合，案例讨论很多。' },

    { id: 'optimization', name: '最优化方法', subject: 'math', topic: 'optimization', credits: 3, term: 5, background: 'common', description: '线性规划与无约束优化，建模和求解同样重要。' },
    { id: 'english5', name: '学术英语', subject: 'english', credits: 3, term: 5, background: 'common', description: '文献检索、学术表达与论文结构，为高年级做准备。' },
    { id: 'politicalEconomy', name: '政治经济学', subject: 'humanities', credits: 3, term: 5, background: 'common', description: '从经典理论理解经济制度与运行机制。' },
    { id: 'database', name: '数据库系统', subject: 'cs', credits: 4, term: 5, background: 'information', description: '关系模型、SQL 与事务，数据要存得住也查得快。' },
    { id: 'networks', name: '计算机网络', subject: 'communication', credits: 4, term: 5, background: 'information', description: '分层协议与网络互连，抓包能看见理论怎么落地。' },
    { id: 'construction', name: '土木工程施工', subject: 'civil', credits: 3, term: 5, background: 'engineering', description: '施工组织、工序与质量控制，现场经验很重要。' },
    { id: 'engineeringGeology', name: '工程地质', subject: 'civil', credits: 3, term: 5, background: 'engineering', description: '岩土性质与地质勘察，工程选址前要先读懂地面以下。' },
    { id: 'corporateFinance', name: '公司金融', subject: 'finance', topic: 'finance', credits: 4, term: 5, background: 'management', description: '投资决策、融资结构与估值，计算和判断并重。' },
    { id: 'humanResource', name: '人力资源管理', subject: 'management', credits: 3, term: 5, background: 'management', description: '招聘、绩效、薪酬与组织发展，核心是人和制度。' },

    { id: 'statistics', name: '应用统计学', subject: 'math', topic: 'statistics', credits: 3, term: 6, background: 'common', description: '假设检验与回归分析，学会从数据里得出结论。' },
    { id: 'english6', name: '专业英语', subject: 'english', credits: 2, term: 6, background: 'common', description: '阅读专业文献与撰写英文说明，词汇量决定速度。' },
    { id: 'law', name: '经济法', subject: 'law', credits: 3, term: 6, background: 'common', description: '合同、公司与市场秩序，案例题需要抓住要件。' },
    { id: 'softwareEngineering', name: '软件工程', subject: 'software', credits: 4, term: 6, background: 'information', description: '需求、设计、测试与团队协作，项目文档占分不少。' },
    { id: 'embedded', name: '嵌入式系统', subject: 'electrical', credits: 4, term: 6, background: 'information', description: '从单片机到实时系统，软硬件边界开始模糊。' },
    { id: 'transport', name: '交通工程', subject: 'transport', credits: 4, term: 6, background: 'engineering', description: '交通流、道路设计与信号控制，和城市日常紧密相关。' },
    { id: 'engineeringEconomics', name: '工程经济学', subject: 'engineering', topic: 'finance', credits: 3, term: 6, background: 'engineering', description: '用现金流和折现率比较方案，工程决策不只看技术。' },
    { id: 'operations', name: '运营管理', subject: 'management', topic: 'operations', credits: 3, term: 6, background: 'management', description: '产能、库存与流程优化，追求效率和成本的平衡。' },
    { id: 'internationalBusiness', name: '国际商务', subject: 'economics', topic: 'international', credits: 3, term: 6, background: 'management', description: '跨市场经营、汇率与供应链，视角从校内拉到全球。' },

    { id: 'bigData', name: '大数据技术', subject: 'cs', credits: 4, term: 7, background: 'information', description: '分布式存储与计算，数据规模上来后思路会变。' },
    { id: 'ai', name: '人工智能导论', subject: 'ai', credits: 4, term: 7, background: 'information', description: '搜索、学习与推理，理解常见算法的适用边界。' },
    { id: 'bridge', name: '桥梁工程', subject: 'civil', topic: 'stress', credits: 4, term: 7, background: 'engineering', description: '桥型、受力与施工，结构安全需要反复验算。' },
    { id: 'seismicDesign', name: '建筑抗震设计', subject: 'civil', credits: 3, term: 7, background: 'engineering', description: '从地震作用到构造措施，理解结构抗震的基本逻辑。' },
    { id: 'projectManagement', name: '项目管理', subject: 'management', topic: 'project', credits: 3, term: 7, background: 'management', description: '范围、进度、成本与风险，计划要能落地。' },
    { id: 'investment', name: '投资学', subject: 'finance', topic: 'finance', credits: 4, term: 7, background: 'management', description: '收益与风险、资产组合和市场有效性，计算题较多。' },
    { id: 'strategicManagement', name: '战略管理', subject: 'management', credits: 3, term: 7, background: 'management', description: '从行业分析到竞争策略，练习在不确定中做判断。' },
    { id: 'professionalEnglish', name: '专业英语文献阅读', subject: 'english', credits: 2, term: 7, background: 'common', description: '精读英文论文，训练摘要和批判性阅读。' },
    { id: 'academicWriting', name: '学术写作', subject: 'general', credits: 2, term: 7, background: 'common', description: '从选题到引用，把研究过程写成规范的文本。' },
    { id: 'researchMethods', name: '研究方法导论', subject: 'general', credits: 2, term: 7, background: 'common', description: '问题、文献、数据与论证，为毕业设计打基础。' },

    { id: 'careerPlanning', name: '职业生涯规划', subject: 'general', credits: 2, term: 8, background: 'common', description: '梳理能力与目标，把毕业选择落到具体行动。' },
    { id: 'innovation', name: '创新创业基础', subject: 'management', credits: 2, term: 8, background: 'common', description: '从问题发现到商业计划，重视团队和可行性。' },
    { id: 'graduationSeminar', name: '毕业专题研讨', subject: 'general', credits: 2, term: 8, background: 'common', description: '围绕毕业设计做汇报和互评，把思路讲清楚。' },
    { id: 'professionalEthics', name: '工程职业伦理', subject: 'engineering', credits: 2, term: 8, background: 'common', description: '用案例讨论工程师的责任、风险和公共安全。' },
    { id: 'graduationCs', name: '毕业设计（信息类）', subject: 'cs', credits: 8, term: 8, background: 'information', description: '把四年学到的知识收束到一个完整作品里。' },
    { id: 'graduationEng', name: '毕业设计（工程类）', subject: 'engineering', credits: 8, term: 8, background: 'engineering', description: '从方案到计算书，完整走一遍工程实践流程。' },
    { id: 'graduationMgmt', name: '毕业设计（经管类）', subject: 'management', credits: 8, term: 8, background: 'management', description: '用数据和理论回答一个真实的管理问题。' }
  ];

  // 参考北京交通大学各学院培养方案的核心课程，按专业补充高年级专业课。
  const MAJOR_COURSES = [
    { id: 'computerArchitecture', name: '计算机体系结构', subject: 'cs', credits: 3, term: 5, background: 'information', major: '计算机科学与技术', description: '指令系统、流水线与存储层次，理解程序性能从哪里来。' },
    { id: 'compiler', name: '编译原理', subject: 'cs', credits: 4, term: 6, background: 'information', major: '计算机科学与技术', description: '词法、语法、语义与代码生成，把高级语言翻译成机器指令。' },
    { id: 'machineLearning', name: '机器学习', subject: 'ai', topic: 'ml', credits: 3, term: 7, background: 'information', major: '计算机科学与技术', description: '监督学习、模型评估与正则化，用数据训练可泛化的模型。' },
    { id: 'graduationComputer', name: '毕业设计（计算机）', subject: 'cs', credits: 8, term: 8, background: 'information', major: '计算机科学与技术', description: '完成一个计算机系统或应用课题，从需求到实现完整交付。' },

    { id: 'communicationPrinciples', name: '通信原理', subject: 'communication', topic: 'signals', credits: 4, term: 5, background: 'information', major: '通信工程', description: '模拟与数字调制、信道编码与噪声分析，通信系统的核心理论。' },
    { id: 'digitalSignalProcessing', name: '数字信号处理', subject: 'communication', topic: 'signals', credits: 3, term: 6, background: 'information', major: '通信工程', description: '采样、Z 变换与数字滤波，把连续信号变成可计算的序列。' },
    { id: 'mobileCommunication', name: '移动通信', subject: 'communication', credits: 3, term: 7, background: 'information', major: '通信工程', description: '蜂窝组网、多址技术与无线信道，理解手机如何保持连接。' },
    { id: 'graduationCommunication', name: '毕业设计（通信）', subject: 'communication', credits: 8, term: 8, background: 'information', major: '通信工程', description: '围绕通信系统、网络或信号处理完成一个完整工程课题。' },

    { id: 'softwareArchitecture', name: '软件体系结构', subject: 'software', credits: 3, term: 5, background: 'information', major: '软件工程', description: '分层、微服务与质量属性，在写代码前先设计系统骨架。' },
    { id: 'softwareTesting', name: '软件测试', subject: 'software', credits: 3, term: 6, background: 'information', major: '软件工程', description: '黑盒与白盒方法、测试用例与缺陷管理，质量要靠证据说话。' },
    { id: 'softwareProjectManagement', name: '软件项目管理', subject: 'software', topic: 'project', credits: 3, term: 7, background: 'information', major: '软件工程', description: '范围、进度、成本与风险管理，让软件项目按计划交付。' },
    { id: 'graduationSoftware', name: '毕业设计（软件）', subject: 'software', credits: 8, term: 8, background: 'information', major: '软件工程', description: '完成一个软件系统，覆盖需求、设计、实现、测试与部署。' },

    { id: 'machineLearningAi', name: '机器学习', subject: 'ai', topic: 'ml', credits: 3, term: 5, background: 'information', major: '人工智能', description: '从线性模型到集成学习，掌握训练与评估的基本方法。' },
    { id: 'deepLearning', name: '深度学习', subject: 'ai', topic: 'ml', credits: 3, term: 6, background: 'information', major: '人工智能', description: '神经网络、反向传播与卷积结构，理解深度模型的训练过程。' },
    { id: 'naturalLanguageProcessing', name: '自然语言处理', subject: 'ai', credits: 3, term: 7, background: 'information', major: '人工智能', description: '文本表示、序列建模与预训练模型，让机器理解和生成语言。' },
    { id: 'graduationAi', name: '毕业设计（人工智能）', subject: 'ai', credits: 8, term: 8, background: 'information', major: '人工智能', description: '围绕智能算法或应用完成数据、模型、实验与论文。' },

    { id: 'soilMechanics', name: '土力学与基础工程', subject: 'civil', topic: 'soil', credits: 4, term: 5, background: 'engineering', major: '土木工程', description: '土的强度、变形与地基承载，先读懂地面以下再谈上部结构。' },
    { id: 'concreteDesign', name: '混凝土结构设计原理', subject: 'civil', credits: 4, term: 6, background: 'engineering', major: '土木工程', description: '受弯、受压与受剪承载力，按规范完成配筋与验算。' },
    { id: 'steelDesign', name: '钢结构设计原理', subject: 'civil', credits: 3, term: 7, background: 'engineering', major: '土木工程', description: '连接、稳定与构件设计，钢材强度高但稳定问题更突出。' },
    { id: 'graduationCivil', name: '毕业设计（土木）', subject: 'civil', credits: 8, term: 8, background: 'engineering', major: '土木工程', description: '完成结构或施工组织设计，从计算书到图纸完整走一遍。' },

    { id: 'transportOrganization', name: '运输组织学', subject: 'transport', topic: 'traffic', credits: 3, term: 5, background: 'engineering', major: '交通运输', description: '客流货流组织、运行图与能力协调，运输系统的日常指挥。' },
    { id: 'railwayOperation', name: '铁路行车组织', subject: 'transport', topic: 'traffic', credits: 4, term: 6, background: 'engineering', major: '交通运输', description: '车站作业、列车运行图与区间能力，铁路运输的核心专业课。' },
    { id: 'transportPlanning', name: '交通规划', subject: 'transport', topic: 'traffic', credits: 3, term: 7, background: 'engineering', major: '交通运输', description: '四阶段法、OD 调查与网络分配，为城市交通提供决策依据。' },
    { id: 'graduationTransport', name: '毕业设计（交通运输）', subject: 'transport', credits: 8, term: 8, background: 'engineering', major: '交通运输', description: '围绕运输组织、规划或运营完成一个真实交通课题。' },

    { id: 'mechanism', name: '机械原理', subject: 'mechanical', topic: 'machine', credits: 4, term: 5, background: 'engineering', major: '机械工程', description: '机构组成、运动分析与力分析，理解机器如何运动。' },
    { id: 'machineDesign', name: '机械设计', subject: 'mechanical', credits: 4, term: 6, background: 'engineering', major: '机械工程', description: '连接、传动与轴系设计，把运动方案落到可制造的零件。' },
    { id: 'manufacturingTechnology', name: '机械制造技术基础', subject: 'mechanical', credits: 3, term: 7, background: 'engineering', major: '机械工程', description: '切削、工艺规程与装配，理解零件从毛坯到成品的路径。' },
    { id: 'graduationMechanical', name: '毕业设计（机械）', subject: 'mechanical', credits: 8, term: 8, background: 'engineering', major: '机械工程', description: '完成机械结构或机电系统设计，兼顾强度、工艺与控制。' },

    { id: 'electricalMachines', name: '电机学', subject: 'electrical', topic: 'power', credits: 4, term: 5, background: 'engineering', major: '电气工程及其自动化', description: '变压器、异步电机与同步电机，电能与机械能转换的核心。' },
    { id: 'powerElectronics', name: '电力电子技术', subject: 'electrical', topic: 'power', credits: 3, term: 6, background: 'engineering', major: '电气工程及其自动化', description: '整流、逆变与斩波电路，用开关器件控制电能形态。' },
    { id: 'powerSystemAnalysis', name: '电力系统分析', subject: 'electrical', topic: 'power', credits: 4, term: 7, background: 'engineering', major: '电气工程及其自动化', description: '潮流、短路与稳定性计算，电网规划运行的基础。' },
    { id: 'graduationElectrical', name: '毕业设计（电气）', subject: 'electrical', credits: 8, term: 8, background: 'engineering', major: '电气工程及其自动化', description: '完成电力系统、电机或电力电子方向的工程设计与分析。' },

    { id: 'intermediateMicroeconomics', name: '中级微观经济学', subject: 'economics', credits: 3, term: 5, background: 'management', major: '经济学', description: '消费者选择、厂商理论与市场结构，用模型解释价格机制。' },
    { id: 'econometrics', name: '计量经济学', subject: 'economics', topic: 'statistics', credits: 3, term: 6, background: 'management', major: '经济学', description: '回归、假设检验与因果识别，用数据检验经济理论。' },
    { id: 'internationalEconomics', name: '国际经济学', subject: 'economics', credits: 3, term: 7, background: 'management', major: '经济学', description: '比较优势、国际贸易与汇率制度，理解开放经济中的选择。' },
    { id: 'graduationEconomics', name: '毕业设计（经济学）', subject: 'economics', credits: 8, term: 8, background: 'management', major: '经济学', description: '围绕现实经济问题完成文献、数据、模型与政策分析。' },

    { id: 'financialMarkets', name: '金融市场与机构', subject: 'finance', credits: 3, term: 5, background: 'management', major: '金融学', description: '银行、证券与保险机构的运行，理解资金如何跨期配置。' },
    { id: 'financialEngineering', name: '金融工程', subject: 'finance', topic: 'finance', credits: 3, term: 6, background: 'management', major: '金融学', description: '衍生品定价、套期保值与无套利思维，金融中的工程方法。' },
    { id: 'financialRiskManagement', name: '金融风险管理', subject: 'finance', credits: 3, term: 7, background: 'management', major: '金融学', description: '市场风险、信用风险与 VaR，识别并度量金融不确定性。' },
    { id: 'graduationFinance', name: '毕业设计（金融）', subject: 'finance', credits: 8, term: 8, background: 'management', major: '金融学', description: '完成金融产品、风险管理或市场分析方向的毕业论文。' },

    { id: 'intermediateAccounting', name: '中级财务会计', subject: 'accounting', credits: 4, term: 5, background: 'management', major: '会计学', description: '资产、负债、收入与财务报表编制，会计专业的核心主干课。' },
    { id: 'costAccounting', name: '成本会计', subject: 'accounting', credits: 3, term: 6, background: 'management', major: '会计学', description: '成本归集、分配与差异分析，为定价和绩效提供依据。' },
    { id: 'auditing', name: '审计学', subject: 'accounting', credits: 3, term: 7, background: 'management', major: '会计学', description: '审计证据、风险导向审计与内部控制，学会验证财务信息。' },
    { id: 'graduationAccounting', name: '毕业设计（会计）', subject: 'accounting', credits: 8, term: 8, background: 'management', major: '会计学', description: '围绕财务报告、审计或成本管理完成一篇应用型论文。' },

    { id: 'organizationalBehavior', name: '组织行为学', subject: 'management', credits: 3, term: 5, background: 'management', major: '工商管理', description: '个体、群体与组织行为，理解制度之外的人的因素。' },
    { id: 'financialManagement', name: '财务管理', subject: 'finance', credits: 3, term: 6, background: 'management', major: '工商管理', description: '筹资、投资、营运资金与股利政策，为企业决策提供财务依据。' },
    { id: 'corporateGovernance', name: '公司治理', subject: 'management', credits: 3, term: 7, background: 'management', major: '工商管理', description: '股权结构、董事会与激励机制，处理所有者与经营者的关系。' },
    { id: 'graduationBusiness', name: '毕业设计（工商管理）', subject: 'management', credits: 8, term: 8, background: 'management', major: '工商管理', description: '围绕企业战略、组织或运营问题完成调研与方案设计。' }
  ];
  COURSES.push(...MAJOR_COURSES);

  // The v2 exam pool order and size are part of seeded save replay.
  const EXAM_QUESTIONS = {
    math: [
      { id: 'math-1', prompt: '当 x 趋近于 0 时，sin(3x)/x 的极限是？', options: ['0', '1', '3', '不存在'], answer: 2, explanation: '把原式写成 3·sin(3x)/(3x)。x 趋于 0 时，后一个因子趋于 1，所以极限是 3。' },
      { id: 'math-2', prompt: '函数 f(x)=x²eˣ 的导数是？', options: ['2xeˣ', 'eˣ(x²+2x)', 'x²eˣ', 'eˣ(x+2)'], answer: 1, explanation: '用乘积法则：(x²eˣ)′=2xeˣ+x²eˣ，提取 eˣ 得 eˣ(x²+2x)。' },
      { id: 'math-3', prompt: '定积分 ∫[0,1] 2x dx 的值是？', options: ['1', '2', '1/2', '0'], answer: 0, explanation: '2x 的原函数为 x²。在上下限代入相减，得到 1²−0²=1。' },
      { id: 'math-4', prompt: '矩阵 [[1,2],[3,4]] 的行列式是？', options: ['-2', '2', '10', '-10'], answer: 0, explanation: '二阶行列式等于主对角线乘积减去副对角线乘积，即 1×4−2×3=−2。' },
      { id: 'math-5', prompt: '同时掷两枚公平骰子，点数之和为 7 的概率是？', options: ['1/12', '1/9', '1/6', '1/3'], answer: 2, explanation: '两枚骰子有 36 个等可能的有序结果。和为 7 的结果有 (1,6) 到 (6,1) 共 6 个，概率为 6/36=1/6。' },
      { id: 'math-6', prompt: '函数 ln(x²+1) 的导数是？', options: ['1/(x²+1)', '2x/(x²+1)', '2x', 'x/(x²+1)'], answer: 1, explanation: '用链式法则。外层 ln(u) 的导数为 1/u，内层 x²+1 的导数为 2x，相乘得到 2x/(x²+1)。' },
      { id: 'math-7', prompt: '级数 ∑(1/2ⁿ)（n 从 1 到无穷）的和是？', options: ['1/2', '1', '2', '发散'], answer: 1, explanation: '这是首项为 1/2、公比为 1/2 的无穷等比级数，和为 (1/2)/(1−1/2)=1。' },
      { id: 'math-8', prompt: '函数 f(x)=x³−3x 的极大值点在？', options: ['x=−1', 'x=1', 'x=0', 'x=3'], answer: 0, explanation: 'f′(x)=3x²−3，在 x=−1 和 x=1 为零。导数在 −1 两侧由正变负，所以 x=−1 是极大值点。' }
    ],
    cs: [
      { id: 'cs-1', prompt: '二进制数 1011 对应的十进制数是？', options: ['9', '10', '11', '13'], answer: 2, explanation: '按位权展开：1011₂=1×2³+0×2²+1×2+1=11。' },
      { id: 'cs-2', prompt: '栈这种数据结构遵循的原则是？', options: ['先进先出', '后进先出', '随机存取', '按优先级出队'], answer: 1, explanation: '栈在同一端入栈和出栈，后放进去的元素先取出，因此是后进先出。' },
      { id: 'cs-3', prompt: '在数组中按下标访问元素，平均时间复杂度是？', options: ['O(1)', 'O(log n)', 'O(n)', 'O(n²)'], answer: 0, explanation: '数组元素大小固定，可用首地址加上下标乘元素大小直接定位，访问次数与长度无关，为 O(1)。' },
      { id: 'cs-4', prompt: 'SQL 中用于查询数据的关键字是？', options: ['SELECT', 'INSERT', 'UPDATE', 'DELETE'], answer: 0, explanation: 'SELECT 负责查询；INSERT、UPDATE、DELETE 分别用于插入、更新和删除。' },
      { id: 'cs-5', prompt: '同一进程内的多个线程通常共享？', options: ['寄存器', '栈', '地址空间', '程序计数器'], answer: 2, explanation: '同一进程的线程共享进程地址空间，可以访问同一堆和全局数据；各自保有栈、寄存器和程序计数器。' },
      { id: 'cs-6', prompt: '哈希表在理想情况下的平均查找复杂度是？', options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'], answer: 0, explanation: '在散列分布良好且装载因子受控时，定位桶是常数时间，桶内平均查找量也是常数，所以平均为 O(1)。' },
      { id: 'cs-7', prompt: '与 TCP 相比，UDP 的主要特点是？', options: ['面向连接', '可靠传输', '无连接、开销小', '自动重传'], answer: 2, explanation: 'UDP 用独立的数据报发送，无需建立连接，也无需为可靠交付维护重传状态，因此开销较小。' },
      { id: 'cs-8', prompt: '递归函数必须包含什么，才能避免无限递归？', options: ['循环变量', '终止条件', '全局变量', '静态变量'], answer: 1, explanation: '递归需要在基础情形直接返回，并让后续调用逐步接近该情形，才能结束调用。' }
    ],
    physics: [
      { id: 'physics-1', prompt: '质量为 2 kg 的物体受到 6 N 的合力，加速度是？', options: ['1 m/s²', '2 m/s²', '3 m/s²', '12 m/s²'], answer: 2, explanation: '牛顿第二定律 F=ma，故 a=F/m=6/2=3 m/s²。' },
      { id: 'physics-2', prompt: '忽略空气阻力，物体自由下落 2 s 的位移约为（g 取 10 m/s²）？', options: ['10 m', '20 m', '30 m', '40 m'], answer: 1, explanation: '由静止开始做匀加速运动，位移 s=gt²/2=10×2²/2=20 m。' },
      { id: 'physics-3', prompt: '质量为 m、速度为 v 的物体，动能是？', options: ['mv', 'mv²', '½mv²', '½mv'], answer: 2, explanation: '从静止把质量 m 的物体加速到 v，净功等于动能增量，动能表达式为 ½mv²。' },
      { id: 'physics-4', prompt: '欧姆定律的表达式是？', options: ['U=IR', 'U=I/R', 'I=UR', 'R=UI'], answer: 0, explanation: '欧姆定律为 I=U/R，把等式乘以 R 可写成 U=IR。' },
      { id: 'physics-5', prompt: '波速、频率与波长的关系是？', options: ['波速=频率×波长', '波速=频率/波长', '波长=频率×波速', '频率=波速×波长'], answer: 0, explanation: '波在一个周期内传播一个波长，因此 v=λ/T=fλ。' },
      { id: 'physics-6', prompt: '在不受外力的孤立系统中，总动量？', options: ['不断增大', '不断减小', '保持不变', '与时间成正比'], answer: 2, explanation: '系统总动量的变化等于外力的总冲量。题设外力为零，总动量守恒。' },
      { id: 'physics-7', prompt: '恒力 F 作用在物体上，位移为 d，夹角为 θ，做功为？', options: ['Fd', 'Fd sinθ', 'Fd cosθ', 'F/d'], answer: 2, explanation: '只有力沿位移方向的分量 F cosθ 做功，所以 W=Fd cosθ。' },
      { id: 'physics-8', prompt: '功率的国际单位是？', options: ['焦耳', '瓦特', '牛顿', '帕斯卡'], answer: 1, explanation: '功率是单位时间内做的功，国际单位为焦耳每秒，也称瓦特。' }
    ],
    engineering: [
      { id: 'engineering-1', prompt: '正应力 σ 的定义是？', options: ['力乘以面积', '力除以面积', '面积除以力', '力除以长度'], answer: 1, explanation: '正应力是垂直于截面的内力除以截面积，即 σ=F/A，常用单位为 Pa 或 MPa。' },
      { id: 'engineering-2', prompt: '结构设计中安全系数通常应？', options: ['小于 1', '等于 1', '大于 1', '等于 0'], answer: 2, explanation: '按本题的安全系数定义，承载能力与设计工作需求之比应大于 1，才能为载荷和材料的不确定性留出余量。' },
      { id: 'engineering-3', prompt: '应变是一个什么量？', options: ['有单位的长度量', '无量纲量', '力的量', '质量的量'], answer: 1, explanation: '线应变是长度变化与原长的比值。分子与分母单位相同，约去后为无量纲量。' },
      { id: 'engineering-4', prompt: '三角形桁架相比四边形框架更稳定的主要原因是？', options: ['材料更轻', '几何不变', '施工更快', '造价更低'], answer: 1, explanation: '三根定长杆围成的三角形形状被边长确定。铰接四边形在边长不变时仍能改变夹角，故前者几何稳定。' },
      { id: 'engineering-5', prompt: '绘制受力分析图时，首先应？', options: ['计算内力', '选择研究对象并隔离', '直接画弯矩图', '确定配筋'], answer: 1, explanation: '先选定并隔离研究对象，才能画出真正作用在它上面的外力和约束反力。' },
      { id: 'engineering-6', prompt: '混凝土最擅长承受的荷载类型是？', options: ['拉力', '压力', '剪力', '扭矩'], answer: 1, explanation: '普通混凝土抗压强、抗拉弱，所以在给出的荷载中最适合承受压力。' },
      { id: 'engineering-7', prompt: '网络计划中，决定工期的线路称为？', options: ['关键线路', '辅助线路', '备用线路', '随机线路'], answer: 0, explanation: '关键线路是决定项目最短完成时间的最长路径。其活动延误且无可用余量时，会延误总工期。' },
      { id: 'engineering-8', prompt: '梁在纯弯曲时，横截面上正应力沿高度通常如何分布？', options: ['均匀', '线性', '抛物线', '随机'], answer: 1, explanation: '纯弯曲时，正应力与到中性轴的距离成正比。横截面上的分布是线性的，中性轴处为零。' }
    ],
    management: [
      { id: 'management-1', prompt: '选择一种方案而放弃的其他方案中价值最高的，称为？', options: ['沉没成本', '机会成本', '固定成本', '边际成本'], answer: 1, explanation: '机会成本是作出选择时所放弃的最佳备选方案的价值。沉没成本则是已经发生、无法收回的成本。' },
      { id: 'management-2', prompt: '其他条件不变时，商品价格上升通常会使需求量？', options: ['增加', '减少', '不变', '先增后减'], answer: 1, explanation: '沿通常向下倾斜的需求曲线，其他条件固定时，价格上涨使需求量减少。' },
      { id: 'management-3', prompt: '会计恒等式是？', options: ['资产=负债+所有者权益', '资产=收入+费用', '利润=资产+负债', '负债=资产+权益'], answer: 0, explanation: '企业资产来自债权人和所有者，因此资产等于负债与所有者权益之和。' },
      { id: 'management-4', prompt: '多生产一单位产品所增加的成本称为？', options: ['平均成本', '固定成本', '边际成本', '机会成本'], answer: 2, explanation: '边际成本描述新增产量的成本变化。新增一单位时，它等于总成本增加的金额。' },
      { id: 'management-5', prompt: 'SWOT 分析中的 “O” 指的是？', options: ['组织', '机会', '运营', '目标'], answer: 1, explanation: 'SWOT 用 S、W 表示内部优势、劣势，用 O、T 表示外部机会、威胁，所以 O 指机会。' },
      { id: 'management-6', prompt: '不随产量变化而变化的成本是？', options: ['可变成本', '固定成本', '边际成本', '平均成本'], answer: 1, explanation: '在相关产量范围内，固定成本的总额保持不变，例如固定租金。' },
      { id: 'management-7', prompt: '一个项目净现值（NPV）大于 0，通常意味着？', options: ['项目一定亏损', '项目值得考虑', '项目没有风险', '项目周期很短'], answer: 1, explanation: 'NPV 是未来净现金流的折现值扣除初始投入。若为正，预计收益超过所采用折现率对应的要求，项目值得进一步考虑。' },
      { id: 'management-8', prompt: '马斯洛需求层次理论中，最低层次的需求是？', options: ['安全需求', '生理需求', '社交需求', '自我实现'], answer: 1, explanation: '马斯洛模型把食物、水、睡眠等生理需求置于底层，安全、归属、尊重和自我实现位于其上。' }
    ],
    english: [
      { id: 'english-1', prompt: '英文单词 “benefit” 最接近的中文意思是？', options: ['损害', '益处', '义务', '证据'], answer: 1, explanation: 'benefit 可作名词，意为益处、好处，如 a benefit of exercise；作动词也可表示使受益。' },
      { id: 'english-2', prompt: '选择语法正确的句子。', options: ['She has lived in Beijing since 2020.', 'She have lived in Beijing since 2020.', 'She has live in Beijing since 2020.', 'She lived in Beijing since 2020.'], answer: 0, explanation: 'since 2020 表示从过去延续至今，用现在完成时。主语 She 取 has，live 的过去分词为 lived。' },
      { id: 'english-3', prompt: '动词 “write” 的过去分词是？', options: ['wrote', 'written', 'writing', 'writed'], answer: 1, explanation: 'write 的不规则变化是 write–wrote–written。wrote 是过去式，written 才是过去分词。' },
      { id: 'english-4', prompt: 'If I ___ more time, I would read more.', options: ['have', 'had', 'will have', 'am having'], answer: 1, explanation: 'would read 表明这是对现在的假设，if 从句用过去式 had，主句用 would 加动词原形。' },
      { id: 'english-5', prompt: '单词 “scarce” 的反义词是？', options: ['rare', 'abundant', 'limited', 'short'], answer: 1, explanation: 'scarce 表示稀缺、供应少；abundant 表示丰富、充足，两者反义。' },
      { id: 'english-6', prompt: '与 “significant” 意思最接近的是？', options: ['important', 'tiny', 'ordinary', 'silent'], answer: 0, explanation: 'significant 可表示重要的或显著的。在这组选项中 important 与其含义最接近。' },
      { id: 'english-7', prompt: '选择正确介词：interested ___ physics.', options: ['in', 'on', 'at', 'for'], answer: 0, explanation: 'interested in 是固定搭配，in 后可接名词或动名词，所以填 in。' },
      { id: 'english-8', prompt: '单词 “analysis” 的复数形式是？', options: ['analysises', 'analyses', 'analysis', 'analysies'], answer: 1, explanation: 'analysis 的复数是 analyses，属于以 -sis 结尾的一类词，复数改为 -ses。' }
    ],
    humanities: [
      { id: 'humanities-1', prompt: '中国近代史通常以哪一事件作为开端？', options: ['甲午战争', '鸦片战争', '辛亥革命', '五四运动'], answer: 1, explanation: '通行的中国近代史分期以 1840 年第一次鸦片战争为开端。其余所列事件均发生在此之后。' },
      { id: 'humanities-2', prompt: '五四运动爆发于哪一年？', options: ['1911 年', '1919 年', '1921 年', '1937 年'], answer: 1, explanation: '五四运动于 1919 年 5 月 4 日在北京爆发，题目询问的年份是 1919 年。' },
      { id: 'humanities-3', prompt: '马克思主义诞生的标志是？', options: ['《共产党宣言》发表', '十月革命胜利', '第一国际成立', '巴黎公社建立'], answer: 0, explanation: '《共产党宣言》于 1848 年发表，通常被视为马克思主义诞生的标志。' },
      { id: 'humanities-4', prompt: '检验真理的唯一标准是？', options: ['权威', '实践', '多数人意见', '逻辑演绎'], answer: 1, explanation: '一种认识是否符合客观实际，要用实践的结果检验。多数人的意见或逻辑自洽本身都无法完成这一检验。' },
      { id: 'humanities-5', prompt: '社会主义核心价值观国家层面的内容是？', options: ['富强、民主、文明、和谐', '自由、平等、公正、法治', '爱国、敬业、诚信、友善', '勤俭、节约、奋斗、创新'], answer: 0, explanation: '国家层面的四个目标是富强、民主、文明、和谐。自由、平等、公正、法治属于社会层面。' },
      { id: 'humanities-6', prompt: '中国共产党的根本宗旨是？', options: ['发展经济', '全心全意为人民服务', '维护世界和平', '推动科技创新'], answer: 1, explanation: '中国共产党的根本宗旨是全心全意为人民服务，其他选项属于具体目标或领域。' },
      { id: 'humanities-7', prompt: '关于量变与质变，下列说法正确的是？', options: ['量变是质变的必要准备', '质变与量变无关', '量变一定立刻引起质变', '质变后不再发生量变'], answer: 0, explanation: '量的积累为性质改变提供条件，达到一定程度才会引起质变。少量变化未必立刻改变事物性质。' },
      { id: 'humanities-8', prompt: '人民群众在历史发展中的作用是？', options: ['历史的创造者', '历史的旁观者', '历史的阻碍者', '只受历史支配'], answer: 0, explanation: '历史唯物主义把人民群众视为社会实践的主体，由此认为人民群众是历史的创造者。' }
    ],
    law: [
      { id: 'law-1', prompt: '合同订立一般要经过哪两个阶段？', options: ['要约和承诺', '协商和公证', '登记和备案', '付款和交付'], answer: 0, explanation: '民法典第四百七十一条规定，合同可以通过要约、承诺的方式订立。要约提出明确的订约意思，承诺表示同意。' },
      { id: 'law-2', prompt: '有限责任公司股东通常以什么为限承担责任？', options: ['全部个人财产', '认缴出资额', '公司全部债务', '家庭财产'], answer: 1, explanation: '依公司法第四条，有限责任公司股东对公司所负的一般出资责任，以其认缴出资额为限。' },
      { id: 'law-3', prompt: '普通民事诉讼时效期间一般为？', options: ['1 年', '2 年', '3 年', '5 年'], answer: 2, explanation: '民法典第一百八十八条规定普通诉讼时效一般为三年。法律另定期限的，适用相应特别规定。' },
      { id: 'law-4', prompt: '劳动合同试用期最长不得超过？', options: ['3 个月', '6 个月', '1 年', '2 年'], answer: 1, explanation: '劳动合同法第十九条规定，三年以上固定期限和无固定期限劳动合同的试用期上限是六个月。较短合同的上限更低，部分合同不得约定试用期。' },
      { id: 'law-5', prompt: '定金数额不得超过主合同标的额的？', options: ['10%', '20%', '30%', '50%'], answer: 1, explanation: '按民法典第五百八十六条，定金一般约定在主合同标的额的 20% 以内，超过部分不产生定金效力。' },
      { id: 'law-6', prompt: '经营者采用网络等方式销售商品，消费者通常享有多久无理由退货期？', options: ['3 日', '7 日', '15 日', '30 日'], answer: 1, explanation: '消费者权益保护法第二十五条规定，符合条件的网络等方式购买的商品，自收到之日起七日内可无理由退货，定作等商品有例外。' },
      { id: 'law-7', prompt: '发明专利权的保护期限一般为？', options: ['10 年', '15 年', '20 年', '50 年'], answer: 2, explanation: '按专利法第四十二条，发明专利权的一般期限是二十年，自申请日起计算。法律另有期限补偿规则。' },
      { id: 'law-8', prompt: '发生劳动争议时，一般应先经过什么程序？', options: ['劳动仲裁', '直接起诉', '刑事立案', '行政复议'], answer: 0, explanation: '按劳动争议调解仲裁法第五条，协商或调解未解决时，一般先申请劳动争议仲裁；法律允许的情况下再向法院起诉。' }
    ],
    sports: [
      { id: 'sports-1', prompt: '正式篮球比赛中，每队场上球员人数是？', options: ['5 人', '6 人', '7 人', '11 人'], answer: 0, explanation: '标准室内五人制篮球每队上场五人。替补球员可换人上场，但不会同时增加场上人数。' },
      { id: 'sports-2', prompt: '正式足球比赛中，每队场上球员人数是？', options: ['5 人', '7 人', '11 人', '15 人'], answer: 2, explanation: '标准十一人制足球每队通常有十一人上场，其中一人是守门员。' },
      { id: 'sports-3', prompt: '标准马拉松比赛的距离是？', options: ['21.0975 km', '42.195 km', '50 km', '100 km'], answer: 1, explanation: '全程马拉松的标准距离为 42.195 km。21.0975 km 是它的一半，即半程马拉松。' },
      { id: 'sports-4', prompt: '标准田径场最内圈一圈的长度通常是？', options: ['200 m', '300 m', '400 m', '800 m'], answer: 2, explanation: '标准室外田径场第一道的一圈距离为 400 m。外侧跑道一圈更长，比赛会用错位起跑补偿。' },
      { id: 'sports-5', prompt: '正式排球比赛中，每队场上球员人数是？', options: ['5 人', '6 人', '7 人', '9 人'], answer: 1, explanation: '标准室内排球每队场上有六人，包含前排和后排各三个轮转位置。' },
      { id: 'sports-6', prompt: '剧烈运动前进行热身的主要目的是？', options: ['增加体重', '降低体温', '减少受伤风险', '提高考试成绩'], answer: 2, explanation: '循序渐进的热身让身体逐步适应运动强度，有助于减少受伤风险。' },
      { id: 'sports-7', prompt: '有氧运动通常具有什么特点？', options: ['中低强度、持续时间较长', '短时间爆发', '完全不需要呼吸', '只锻炼上肢'], answer: 0, explanation: '有氧运动以有氧供能为主，通常可用中低强度持续完成，例如快走或慢跑。' },
      { id: 'sports-8', prompt: '成年人正常静息心率通常为每分钟？', options: ['20～40 次', '60～100 次', '120～160 次', '180 次以上'], answer: 1, explanation: '普通成年人安静时的常见参考范围为每分钟 60～100 次。训练状态等因素会影响个体读数。' }
    ],
    general: [
      { id: 'general-1', prompt: '论文中引用他人观点时，最重要的学术规范是？', options: ['改写后不必标注', '注明出处', '只引用中文文献', '删掉作者姓名'], answer: 1, explanation: '引用他人观点须清楚交代出处，使读者能追溯材料。换成自己的表述仍需标明原观点来源。' },
      { id: 'general-2', prompt: '文献综述的主要作用是？', options: ['堆砌参考文献', '梳理已有研究并说明研究缺口', '代替实验数据', '证明作者阅读量'], answer: 1, explanation: '文献综述按问题组织和比较已有研究，说明现有结论及其缺口，为研究问题定位。' },
      { id: 'general-3', prompt: '随机抽样的主要目的是？', options: ['提高样本代表性', '保证结果一定显著', '减少样本数量', '避免使用统计方法'], answer: 0, explanation: '随机抽样可降低由人为选择导致的系统偏差，从而有助于提高样本代表性。显著性仍取决于数据与研究设计。' },
      { id: 'general-4', prompt: '关于相关与因果，下列说法正确的是？', options: ['相关一定意味着因果', '有因果就一定没有相关', '相关不一定意味着因果', '两者完全无关'], answer: 2, explanation: '两变量相关可以来自共同原因、因果关系或巧合。只看到一同变化，无法确定谁导致谁。' },
      { id: 'general-5', prompt: '毕业论文摘要通常应概括？', options: ['研究目的、方法、结果和结论', '所有参考文献', '致谢名单', '实验原始数据'], answer: 0, explanation: '摘要压缩呈现研究解决什么问题、如何开展、得出什么结果以及有何结论，便于读者判断正文是否相关。' },
      { id: 'general-6', prompt: '职业生涯规划的第一步通常是？', options: ['直接投递简历', '认识自我并了解外部环境', '比较薪资高低', '等待机会出现'], answer: 1, explanation: '规划职业时先明确兴趣、能力和需求，再了解岗位与环境，才能比较方向并安排具体行动。' },
      { id: 'general-7', prompt: '创新创业中最小可行产品（MVP）的主要目的是？', options: ['一次性完成全部功能', '快速验证核心假设', '降低产品质量', '避免用户反馈'], answer: 1, explanation: 'MVP 用最小投入制作能够接受真实反馈的版本，重点是检验核心假设，再决定往哪里迭代。' },
      { id: 'general-8', prompt: '北京交通大学的前身是？', options: ['京师大学堂', '铁路管理传习所', '南洋公学', '清华学堂'], answer: 1, explanation: '北京交通大学章程记载，学校前身是 1909 年创办的铁路管理传习所。' }
    ],
    transport: [
      { id: 'transport-1', prompt: '交通流三参数关系为 Q=K×V。某路段密度 40 辆/km、平均速度 30 km/h，流量约为？', options: ['700 辆/h', '1200 辆/h', '1600 辆/h', '2400 辆/h'], answer: 1, explanation: '按 Q=K×V 计算，40 辆/km × 30 km/h = 1200 辆/h，距离单位相消。' },
      { id: 'transport-2', prompt: '一条车道基本通行能力为 1800 pcu/h，2 条车道综合折减系数取 0.9，设计通行能力约为？', options: ['1800 pcu/h', '3240 pcu/h', '3600 pcu/h', '4000 pcu/h'], answer: 1, explanation: '两车道未经折减时为 1800×2=3600 pcu/h，再乘折减系数 0.9，得 3240 pcu/h。' },
      { id: 'transport-3', prompt: '铁路区间追踪列车间隔时间为 8 分钟，按 1440 分钟计算，区间通过能力约为？', options: ['90 列/日', '120 列/日', '180 列/日', '240 列/日'], answer: 2, explanation: '在题设按全天连续使用的简化模型下，区间通过能力为可用分钟数除以追踪间隔，即 1440/8=180 列/日。' },
      { id: 'transport-4', prompt: '交通规划四阶段法中，紧接“出行生成”之后的步骤是？', options: ['交通分布', '方式划分', '交通分配', '网络设计'], answer: 0, explanation: '四阶段法通常按出行生成、交通分布、方式划分、交通分配进行，因此出行生成后的步骤是交通分布。' },
      { id: 'transport-5', prompt: 'M/M/1 排队系统中，到达率 6 人/h、服务率 10 人/h，服务台利用率是？', options: ['0.4', '0.6', '1.6', '4.0'], answer: 1, explanation: '单服务台利用率 ρ=到达率/服务率，两者单位一致，得到 6/10=0.6。' },
      { id: 'transport-6', prompt: '交通规划中的 OD 矩阵主要描述？', options: ['道路几何线形', '起讫点之间的出行量', '车辆排放水平', '公交票价结构'], answer: 1, explanation: 'OD 矩阵的一行代表起点、一列代表终点，单元格记录相应起讫点之间的出行量。' }
    ],
    civil: [
      { id: 'civil-1', prompt: '某点总应力为 200 kPa，孔隙水压力为 80 kPa，有效应力是？', options: ['80 kPa', '120 kPa', '200 kPa', '280 kPa'], answer: 1, explanation: '土体有效应力等于总应力减孔隙水压力，因此 200−80=120 kPa。' },
      { id: 'civil-2', prompt: '土体中孔隙体积为 0.3 m³、固体颗粒体积为 0.6 m³，孔隙比 e 是？', options: ['0.3', '0.5', '1.5', '2.0'], answer: 1, explanation: '孔隙比的分母是固体颗粒体积，e=0.3/0.6=0.5。以总体积作分母算的是孔隙率。' },
      { id: 'civil-3', prompt: '钢筋混凝土保护层最主要的作用是？', options: ['提高混凝土强度', '保护钢筋并保证耐久性', '减少模板用量', '代替箍筋'], answer: 1, explanation: '混凝土保护层将钢筋与外部环境隔开，有助于延缓钢筋锈蚀，保证结构耐久性。' },
      { id: 'civil-4', prompt: '结构可靠指标 β 增大时，结构的失效概率通常？', options: ['增大', '减小', '不变', '先增后减'], answer: 1, explanation: '在常用结构可靠度模型中，可靠指标 β 越大，状态偏离失效边界越远，失效概率通常越低。' },
      { id: 'civil-5', prompt: '土的三相组成中，构成土骨架的是？', options: ['固相颗粒', '孔隙水', '孔隙气', '毛细水'], answer: 0, explanation: '土由固体颗粒、液体和气体组成，传递接触力的固体颗粒共同构成土骨架。' },
      { id: 'civil-6', prompt: '梁在纯弯曲时，横截面中性轴处的正应力为？', options: ['最大值', '零', '拉应力', '压应力'], answer: 1, explanation: '纯弯曲正应力与到中性轴的有符号距离成正比。在中性轴上距离为零，正应力为零。' }
    ],
    mechanical: [
      { id: 'mechanical-1', prompt: '一对齿轮齿数分别为 20 和 60，传动比 i 是？', options: ['1/3', '2', '3', '6'], answer: 2, explanation: '对于题中 20 齿为主动轮、60 齿为从动轮的取法，传动比 i=从动轮齿数/主动轮齿数=60/20=3。' },
      { id: 'mechanical-2', prompt: '某机械输入功率 1000 W、输出功率 800 W，机械效率是？', options: ['20%', '80%', '125%', '800%'], answer: 1, explanation: '效率等于输出功率除以输入功率，800/1000=0.8，即 80%。' },
      { id: 'mechanical-3', prompt: '铰链四杆机构中，曲柄存在的条件之一是？', options: ['曲柄为最长杆', '曲柄为最短杆且满足杆长条件', '连杆为最短杆', '机架为最短杆'], answer: 1, explanation: '铰链四杆机构能否出现整周转动，首先看最短杆与最长杆之和能否不超过其余两杆之和；还要结合固定杆的位置判断机构类型。' },
      { id: 'mechanical-4', prompt: '45 钢调质处理的主要目的是？', options: ['提高综合力学性能', '降低硬度至零', '消除所有合金元素', '提高导电性'], answer: 0, explanation: '调质通常指淬火后高温回火，用于兼顾强度与韧性，改善综合力学性能。' },
      { id: 'mechanical-5', prompt: '带传动相对齿轮传动的一个典型优点是？', options: ['传动比绝对准确', '过载时可打滑起保护作用', '不需要张紧', '适合高温高速重载'], answer: 1, explanation: '普通摩擦式带传动在载荷过大时可能打滑，起到过载保护作用。打滑也意味着传动比会有偏差。' },
      { id: 'mechanical-6', prompt: '螺栓连接中施加预紧力的主要作用是？', options: ['增大螺栓直径', '防止连接松动并提高刚度', '减小被连接件厚度', '改变螺纹旋向'], answer: 1, explanation: '预紧力使结合面先压紧，有助于保持接触并减小载荷变化时的位移，从而提高刚度、减少松动。' }
    ],
    electrical: [
      { id: 'electrical-1', prompt: '三相对称负载线电压 380 V、线电流 10 A、功率因数 0.8，有功功率约为？', options: ['3.04 kW', '5.26 kW', '6.58 kW', '10.0 kW'], answer: 1, explanation: '用三相有功功率公式 P=√3·U线·I线·cosφ。代入 √3×380×10×0.8 W，约为 5.26 kW。' },
      { id: 'electrical-2', prompt: '变压器一次侧 10000 V、二次侧 400 V，变比约为？', options: ['0.04', '4', '25', '400'], answer: 2, explanation: '以一次侧电压与二次侧电压之比为变比，代入 10000/400=25。' },
      { id: 'electrical-3', prompt: '50 Hz 电源供电、极对数为 2 的同步电机，同步转速是？', options: ['750 r/min', '1000 r/min', '1500 r/min', '3000 r/min'], answer: 2, explanation: '同步转速 n=60f/p，p 为极对数，代入 60×50/2=1500 r/min。' },
      { id: 'electrical-4', prompt: '提高工业负载功率因数的主要好处是？', options: ['增大线路电流', '减少线路损耗并释放容量', '提高频率', '降低电压等级'], answer: 1, explanation: '在电压和有功功率不变时，提高功率因数可减小电流。线路损耗按 I²R 减少，设备也能腾出容量。' },
      { id: 'electrical-5', prompt: '继电保护的“选择性”是指？', options: ['只保护最重要设备', '只切除故障设备并缩小停电范围', '动作越快越好', '只在白天动作'], answer: 1, explanation: '保护装置优先切除发生故障的元件或区段，使其余部分尽可能保持运行，这体现选择性。' },
      { id: 'electrical-6', prompt: '电力系统一次调频主要依靠？', options: ['发电机调速器', '手动拉闸', '更换变压器', '增加电缆截面'], answer: 0, explanation: '一次调频依靠机组对频率偏差快速作出本地响应。传统发电机组由调速器调节原动机输入，进而改变有功出力。' }
    ],
    communication: [
      { id: 'communication-1', prompt: '某模拟信号最高频率为 4 kHz，按奈奎斯特采样定理，最低采样频率是？', options: ['2 kHz', '4 kHz', '8 kHz', '16 kHz'], answer: 2, explanation: '按理想奈奎斯特采样关系，最低采样频率取最高信号频率的两倍，即 2×4=8 kHz。' },
      { id: 'communication-2', prompt: '信道带宽 3 kHz、信噪比 7，按香农公式，信道容量约为？', options: ['3 kb/s', '6 kb/s', '9 kb/s', '21 kb/s'], answer: 2, explanation: '用香农公式 C=B log₂(1+S/N)，得 3·log₂(8)=9 kb/s。' },
      { id: 'communication-3', prompt: '频率为 300 MHz 的电磁波，在自由空间中的波长约为？', options: ['0.1 m', '1 m', '3 m', '300 m'], answer: 1, explanation: '波长 λ=c/f。以 c≈3×10⁸ m/s、f=300×10⁶ Hz 代入，得到约 1 m。' },
      { id: 'communication-4', prompt: '数字通信中误码率的定义是？', options: ['错误比特数除以总比特数', '信号功率除以噪声功率', '带宽除以符号率', '发送功率除以接收功率'], answer: 0, explanation: '误码率估计值是错误比特数占传输总比特数的比例，用于衡量比特传输的可靠程度。' },
      { id: 'communication-5', prompt: '调制在通信系统中的主要作用是？', options: ['消除所有噪声', '把信号频谱搬移到适合信道传输的位置', '提高电源电压', '压缩数据文件'], answer: 1, explanation: '调制把基带信号搬移到适合传输的频段，使其能经过指定信道或与其他信号共存。' },
      { id: 'communication-6', prompt: '8PSK 调制中，每个符号携带的信息量为？', options: ['1 bit', '2 bit', '3 bit', '8 bit'], answer: 2, explanation: '8PSK 有 8 个可区分的相位状态。每个符号可表示 log₂8=3 个比特。' }
    ],
    software: [
      { id: 'software-1', prompt: '软件设计中通常追求的质量目标是？', options: ['高耦合、低内聚', '高内聚、低耦合', '高耦合、高内聚', '低耦合、低内聚'], answer: 1, explanation: '高内聚指一个模块内部职责集中，低耦合指模块之间依赖少，两者都有利于独立修改和测试。' },
      { id: 'software-2', prompt: '黑盒测试主要依据什么设计测试用例？', options: ['程序内部语句', '需求规格说明', '编译器版本', '数据库索引'], answer: 1, explanation: '黑盒测试从外部行为判断功能是否符合预期，因此通常根据需求规格和接口约定设计输入及预期输出。' },
      { id: 'software-3', prompt: '敏捷开发中的 Sprint 通常指？', options: ['一个固定时长的迭代周期', '一次数据库备份', '一种编程语言', '最终用户手册'], answer: 0, explanation: 'Sprint 是 Scrum 中固定时长的迭代，在这一周期内由团队形成可用增量。' },
      { id: 'software-4', prompt: 'Git 中把暂存区修改记录到本地仓库的命令是？', options: ['git push', 'git commit', 'git clone', 'git status'], answer: 1, explanation: 'git commit 以暂存区为内容创建本地提交。git push 将已有提交推送到远端。' },
      { id: 'software-5', prompt: '软件需求规格说明书（SRS）主要描述？', options: ['服务器采购清单', '系统应满足的功能与非功能需求', '源代码注释规范', '员工排班表'], answer: 1, explanation: 'SRS 用于说明系统要提供的功能和必须满足的性能、安全性等非功能约束，供设计和验收使用。' },
      { id: 'software-6', prompt: '软件生命周期中，详细设计通常紧接在哪个阶段之后？', options: ['需求分析', '系统测试', '运行维护', '项目验收'], answer: 0, explanation: '在题目采用的简化软件生命周期中，先明确需求，再设计实现方案，然后开发与测试。若单列概要设计，它位于需求分析和详细设计之间。' }
    ],
    economics: [
      { id: 'economics-1', prompt: '选择读研而放弃的直接工作收入，属于？', options: ['沉没成本', '机会成本', '固定成本', '会计成本'], answer: 1, explanation: '读研时放弃的直接工作收入，是选择读研所放弃的备选收益，属于机会成本。' },
      { id: 'economics-2', prompt: '按支出法核算 GDP，通常包括？', options: ['消费、投资、政府购买和净出口', '工资、租金和利润', '进口、出口和关税', '储蓄、投资和税收'], answer: 0, explanation: '支出法从最终支出核算 GDP，公式为消费 C、投资 I、政府购买 G 和净出口 X−M 之和。' },
      { id: 'economics-3', prompt: '需求价格弹性绝对值大于 1 时，该商品需求属于？', options: ['缺乏弹性', '单位弹性', '富有弹性', '完全无弹性'], answer: 2, explanation: '需求价格弹性绝对值大于 1，表示需求量的变动比例大于价格的变动比例，属于富有弹性。' },
      { id: 'economics-4', prompt: '居民消费价格指数（CPI）主要用于衡量？', options: ['股票价格变化', '居民消费商品和服务的价格变化', '工业增加值', '财政赤字规模'], answer: 1, explanation: 'CPI 追踪居民消费篮子的价格变化，反映居民消费商品和服务价格的总体变动。' },
      { id: 'economics-5', prompt: '边际效用递减规律是指？', options: ['消费越多总效用越低', '连续增加消费时新增效用逐渐减少', '价格越高需求越大', '收入越高储蓄越少'], answer: 1, explanation: '边际效用是多消费一单位带来的额外效用。其他条件不变时，连续消费通常使每增加一单位带来的效用下降。' },
      { id: 'economics-6', prompt: '比较优势理论认为，各国应专业化生产？', options: ['绝对成本最低的产品', '机会成本较低的产品', '价格最高的产品', '进口最多的产品'], answer: 1, explanation: '比较优势看相对机会成本。一个国家适合专门生产本国机会成本相对较低的产品，即使它并无绝对成本优势。' }
    ],
    finance: [
      { id: 'finance-1', prompt: '年利率 10%，2 年后收到 1210 元，其现值约为？', options: ['1000 元', '1100 元', '1200 元', '1210 元'], answer: 0, explanation: '按复利折现，现值 PV=FV/(1+r)²=1210/1.1²=1000 元。' },
      { id: 'finance-2', prompt: '市场利率上升时，固定利率债券价格通常？', options: ['上升', '下降', '不变', '先降后升'], answer: 1, explanation: '固定利率债券的现金流不随市场利率变化。市场利率上升会提高折现率，使这些现金流的现值下降。' },
      { id: 'finance-3', prompt: '无风险利率 3%、市场风险溢价 8%、β=1.2，按 CAPM 预期收益率为？', options: ['9.6%', '12.6%', '13.0%', '14.4%'], answer: 1, explanation: 'CAPM 预期收益率等于无风险利率加 β 乘风险溢价，3%+1.2×8%=12.6%。' },
      { id: 'finance-4', prompt: '夏普比率的计算公式是？', options: ['(组合收益-无风险利率)/组合标准差', '组合收益/无风险利率', '无风险利率/组合方差', '组合标准差/组合收益'], answer: 0, explanation: '夏普比率用组合超出无风险利率的收益除以组合收益的标准差，衡量每单位总波动对应的超额收益。' },
      { id: 'finance-5', prompt: '通过分散投资主要可以降低？', options: ['系统性风险', '非系统性风险', '通货膨胀', '无风险利率'], answer: 1, explanation: '个别资产特有的波动可通过分散持有而互相抵消，主要降低非系统性风险。共同市场风险仍然存在。' },
      { id: 'finance-6', prompt: '半强式有效市场假说认为，资产价格反映了？', options: ['只有历史价格', '所有公开信息', '只有内幕信息', '所有未来信息'], answer: 1, explanation: '半强式有效市场假说认为价格反映所有公开信息。只有历史价格属于更窄的弱式范围。' }
    ],
    accounting: [
      { id: 'accounting-1', prompt: '借贷记账法的基本记账规则是？', options: ['有借必有贷，借贷必相等', '只记借方不记贷方', '借贷金额可以不等', '资产增加记贷方'], answer: 0, explanation: '借贷记账法对每笔经济业务作相互对应的借贷登记，借方合计与贷方合计必须相等。' },
      { id: 'accounting-2', prompt: '会计基本等式是？', options: ['资产=负债+所有者权益', '资产=收入+费用', '利润=资产+负债', '负债=资产+权益'], answer: 0, explanation: '资产由债权人和所有者提供资金，因此会计基本等式为资产=负债+所有者权益。' },
      { id: 'accounting-3', prompt: '权责发生制要求收入和费用按什么确认？', options: ['现金收付时点', '权利和责任发生期间', '年末统一确认', '合同签订时点'], answer: 1, explanation: '权责发生制以收入的取得和费用的发生归属期间确认，收付款可能发生在不同期间。' },
      { id: 'accounting-4', prompt: '设备原值 100000 元、预计净残值 5000 元、使用 5 年，直线法年折旧额为？', options: ['18000 元', '19000 元', '20000 元', '21000 元'], answer: 1, explanation: '直线法每年计提相同的折旧。可折旧金额是原值减预计净残值，年折旧额为 (100000−5000)/5=19000 元。' },
      { id: 'accounting-5', prompt: '利润表中，利润通常等于？', options: ['收入减费用', '资产减负债', '现金流入减流出', '负债加所有者权益'], answer: 0, explanation: '利润反映一个期间的经营成果，简化为该期间确认的收入减去费用，不等同于现金收付差额。' },
      { id: 'accounting-6', prompt: '先进先出法在物价上涨时，通常使期末存货价值？', options: ['偏低', '偏高', '为零', '与后进先出法相同'], answer: 1, explanation: '物价上涨时，先进先出使较早、较低成本的存货先结转，期末留下的库存成本相对较高。' }
    ],
    chemistry: [
      { id: 'chemistry-1', prompt: '水的摩尔质量约为？', options: ['16 g/mol', '18 g/mol', '20 g/mol', '36 g/mol'], answer: 1, explanation: '水的化学式为 H₂O。按相对原子质量 H≈1、O≈16 计算，摩尔质量约为 2×1+16=18 g/mol。' },
      { id: 'chemistry-2', prompt: '0.01 mol/L 盐酸溶液的 pH 约为？', options: ['1', '2', '7', '12'], answer: 1, explanation: '在题目的稀溶液近似下，盐酸完全电离，氢离子浓度约为 10⁻² mol/L，pH=−log₁₀(10⁻²)=2。' },
      { id: 'chemistry-3', prompt: '氧化还原反应的本质是？', options: ['电子转移', '质子转移', '分子扩散', '热量传递'], answer: 0, explanation: '氧化反应失电子，还原反应得电子，所以氧化还原过程的本质是电子转移。' },
      { id: 'chemistry-4', prompt: '勒夏特列原理用于判断？', options: ['反应速率常数', '外界条件改变时化学平衡的移动方向', '分子量大小', '溶液颜色'], answer: 1, explanation: '勒夏特列原理用于判断温度、浓度或压强等条件改变后，已达平衡的体系将向哪边移动。' },
      { id: 'chemistry-5', prompt: '理想气体状态方程是？', options: ['PV=nRT', 'P=VnRT', 'PV=n/RT', 'P+n=VRT'], answer: 0, explanation: '理想气体状态方程为 PV=nRT。P 是压强，V 是体积，n 是物质的量，T 使用绝对温度。' },
      { id: 'chemistry-6', prompt: '共价键形成的主要原因是？', options: ['原子间共享电子', '原子间完全转移质子', '原子核融合', '分子间氢键断裂'], answer: 0, explanation: '共价键形成时，成键原子之间共享电子。完全转移电子后形成的静电结合属于离子键。' }
    ],
    ai: [
      { id: 'ai-1', prompt: '监督学习与无监督学习的主要区别是？', options: ['是否使用标注数据', '是否使用计算机', '是否需要数学', '是否处理图像'], answer: 0, explanation: '监督学习从输入与标注目标构成的样本中学习，无监督学习通常在未标注数据中寻找结构。' },
      { id: 'ai-2', prompt: '某分类器 TP=40、FP=10，精确率是？', options: ['20%', '80%', '90%', '100%'], answer: 1, explanation: '精确率是预测为正的样本中实际为正的比例，即 TP/(TP+FP)=40/(40+10)=80%。' },
      { id: 'ai-3', prompt: '某分类器 TP=40、FN=10，召回率是？', options: ['20%', '80%', '90%', '100%'], answer: 1, explanation: '召回率是实际为正的样本中被正确找出的比例，即 TP/(TP+FN)=40/(40+10)=80%。' },
      { id: 'ai-4', prompt: '模型训练误差很低但验证误差很高，通常说明？', options: ['欠拟合', '过拟合', '数据泄漏已消除', '模型没有参数'], answer: 1, explanation: '训练误差很低、验证误差却高，说明模型记住了训练数据中的模式甚至噪声，泛化较差，是典型的过拟合现象。' },
      { id: 'ai-5', prompt: '梯度下降法更新参数时，通常沿梯度的？', options: ['正方向', '负方向', '垂直方向', '随机方向'], answer: 1, explanation: '梯度指向目标函数上升最快的局部方向。为了降低损失，梯度下降沿负梯度方向更新参数。' },
      { id: 'ai-6', prompt: '交叉验证的主要作用是？', options: ['增加训练数据量', '更稳定地评估模型泛化能力', '消除所有偏差', '加快推理速度'], answer: 1, explanation: '交叉验证轮换训练集和验证集，再综合各折结果，减少一次数据划分带来的偶然性，更稳定地估计泛化能力。' }
    ]
  };

  // Extra fixed questions for library practice.
  const PRACTICE_ADDITIONS = {
    math: [
      { id: 'math-9', prompt: '用二分法在 [1,2] 内求 x³−x−2=0 的根。第一次取中点后，下一个区间是？', options: ['[1.5,2]', '[1,1.5]', '[1,2.5]', '[1.25,1.75]'], answer: 0, explanation: 'f(1.5)=−0.125，f(2)=4，两点异号，根保留在 [1.5,2]。' },
      { id: 'math-10', prompt: '方程组 x+2y=8、2x+4y=17 有多少组解？', options: ['唯一解', '无解', '无穷多组解', '恰有两组解'], answer: 1, explanation: '第一式乘 2 得 2x+4y=16，与第二式的右端 17 矛盾。' },
      { id: 'math-11', prompt: '一批产品中 60% 来自甲线、40% 来自乙线。甲、乙次品率分别为 1%、4%。随机抽到次品的概率是？', options: ['2.5%', '4.0%', '2.2%', '5.0%'], answer: 2, explanation: '按产线划分互斥情况，用全概率公式 0.6×1%+0.4×4%=2.2%。' },
      { id: 'math-12', prompt: 'f(x,y)=x²y+3y² 在 (2,1) 处对 y 的偏导数是？', options: ['4', '7', '14', '10'], answer: 3, explanation: '求对 y 的偏导时把 x 当常数，得 x²+6y，代入 (2,1) 得 4+6=10。' },
      { id: 'math-13', prompt: 'ρ(x)=2x 是区间 [0,1] 上的概率密度，随机变量 X 的期望是？', options: ['2/3', '1/2', '1/3', '1'], answer: 0, explanation: '求期望需对 xρ(x) 积分。∫[0,1] 2x² dx=2/3。' },
      { id: 'math-14', prompt: '判断交错级数 ∑((-1)ⁿ⁺¹/n)（n 从 1 到无穷）的收敛性。', options: ['绝对收敛', '条件收敛', '发散', '仅偶数项收敛'], answer: 1, explanation: '1/n 单调降至 0，原级数按交错级数判别法收敛。取绝对值则为发散的调和级数，所以仅条件收敛。' }
    ],
    cs: [
      { id: 'cs-9', prompt: '伪代码先令 s=0，再依次对 i=1、2、3 执行 s=s+i，最终 s 等于多少？', options: ['3', '6', '5', '9'], answer: 1, explanation: '三次迭代分别使 s 变为 1、3、6，最后得到 6。' },
      { id: 'cs-10', prompt: '数组 a=[4,9,2] 使用从 0 开始的下标，执行 a[1]=a[0]+a[2] 后，a 是？', options: ['[6,9,2]', '[4,11,2]', '[4,6,2]', '[4,9,6]'], answer: 2, explanation: 'a[0] 和 a[2] 分别为 4、2，和为 6。赋值只替换下标 1 的第二个元素。' },
      { id: 'cs-11', prompt: '伪代码 f(n) 先判断 n 是否为偶数，偶数返回 n/2，否则返回 3n+1。f(7) 返回什么？', options: ['3.5', '14', '21', '22'], answer: 3, explanation: '7 是奇数，执行否则分支，返回 3×7+1=22。' },
      { id: 'cs-12', prompt: '无权图中，要求从起点到其他各点的最少边数，适合用什么方法？', options: ['广度优先搜索', '深度优先搜索后直接取首次访问深度', '哈希查找', '归并排序'], answer: 0, explanation: '广度优先搜索按与起点的边数从小到大逐层访问。节点第一次被发现时，其层数就是最少边数。' },
      { id: 'cs-13', prompt: '要让数据库里两次余额更新在失败时一起回滚，应依靠事务的哪项性质？', options: ['持久性', '原子性', '隔离性', '排序稳定性'], answer: 1, explanation: '原子性要求同一事务中的操作全部成功或全部回退。隔离性主要处理并发影响，持久性保护已提交结果。' },
      { id: 'cs-14', prompt: '所有到达时间相同的任务统一按到达顺序处理。甲、乙、丙依次入队，不做优先级调整，出队顺序是？', options: ['丙、乙、甲', '乙、甲、丙', '甲、乙、丙', '甲、丙、乙'], answer: 2, explanation: '队列从队尾入队、从队首出队，先进入的任务会先离开。' }
    ],
    physics: [
      { id: 'physics-9', prompt: '质量 0.5 kg 的水吸收 4200 J 热量，不计热损失。水的比热容为 4200 J/(kg·°C)，温度升高多少？', options: ['0.5 °C', '1 °C', '2 °C', '4 °C'], answer: 2, explanation: '用 Q=mcΔT，得 ΔT=4200/(0.5×4200)=2 °C。' },
      { id: 'physics-10', prompt: '凸透镜焦距为 10 cm，物体在透镜前 30 cm。按薄透镜公式，实像距透镜多少？', options: ['7.5 cm', '20 cm', '30 cm', '15 cm'], answer: 3, explanation: '1/f=1/u+1/v，故 1/v=1/10−1/30=1/15，像距为 15 cm。' },
      { id: 'physics-11', prompt: '电路中的 4 μF 和 6 μF 电容并联，两端接在相同的两点。等效电容为？', options: ['10 μF', '2.4 μF', '5 μF', '24 μF'], answer: 0, explanation: '并联时各支路电压相同，总电荷等于各支路电荷之和，等效电容为 4+6=10 μF。' },
      { id: 'physics-12', prompt: '弹簧的劲度系数为 200 N/m，从自然长度拉长 0.10 m。弹性势能为？', options: ['2 J', '1 J', '10 J', '20 J'], answer: 1, explanation: '弹力随位移线性增大，储存的能量为 kx²/2=200×0.10²/2=1 J。' },
      { id: 'physics-13', prompt: '体积为 0.003 m³ 的物体完全浸没在水中，取水密度 1000 kg/m³、g=10 m/s²。浮力为？', options: ['3 N', '300 N', '30 N', '0.03 N'], answer: 2, explanation: '浮力等于排开液体的重力。完全浸没时排开体积为 0.003 m³，故 F=1000×10×0.003=30 N。' },
      { id: 'physics-14', prompt: '1 L 封闭理想气体在温度不变时压缩至 0.5 L。新压强约为原来的几倍？', options: ['0.5 倍', '1 倍', '4 倍', '2 倍'], answer: 3, explanation: '物质的量和温度不变时 PV 为常数，体积减半使压强增至两倍。' }
    ],
    engineering: [
      { id: 'engineering-9', prompt: '比例为 1∶50 的图上，一条边画了 60 mm，实际长度是多少？', options: ['1.2 m', '0.3 m', '30 m', '3 m'], answer: 3, explanation: '1∶50 表示图上 1 mm 对应实际 50 mm。60×50=3000 mm=3 m。' },
      { id: 'engineering-10', prompt: '从物体正上方观察得到的正投影视图是什么？', options: ['俯视图', '主视图', '左视图', '后视图'], answer: 0, explanation: '三视图按固定方向投影，俯视图对应从上向下观察。' },
      { id: 'engineering-11', prompt: '需要表现实心式外形遮住的内部孔槽，哪种表达方式最直观？', options: ['只补标中心线', '用经过孔槽的剖视图', '把整张图等比例缩小', '只画不经过孔槽的外轮廓'], answer: 1, explanation: '剖切经过孔槽后，剖视图可直接显示内部结构的轮廓和位置。' },
      { id: 'engineering-12', prompt: '手柄轴心到施力点的距离为 0.25 m，垂直于手柄施力 40 N，力矩是多少？', options: ['160 N·m', '40 N·m', '10 N·m', '0.625 N·m'], answer: 2, explanation: '力垂直手柄时，力臂等于轴心到施力点的距离，力矩为 40×0.25=10 N·m。' },
      { id: 'engineering-13', prompt: '标注 20±0.10 mm 的尺寸允许区间为 19.90～20.10 mm。测得 20.08 mm，应怎样判定？', options: ['超上限 0.08 mm', '超上限 0.02 mm', '低于下限', '该尺寸合格'], answer: 3, explanation: '按上下限比较，19.90≤20.08≤20.10，且距上限还有 0.02 mm。' },
      { id: 'engineering-14', prompt: '体积不变的实心零件从铝换成密度更大的材料，零件质量怎么变？', options: ['增大', '减小', '不变', '仅取决于零件形状'], answer: 0, explanation: '由 m=ρV，体积固定时质量与密度成正比。更高的密度意味着更大的质量。' }
    ],
    management: [
      { id: 'management-9', prompt: '负责人决定未来一学期的目标、预算和完成节点。这主要体现管理的哪项职能？', options: ['计划', '控制', '领导', '组织'], answer: 0, explanation: '计划先确定目标和实现方式。控制是执行后衡量偏差并纠正，组织侧重分工与配置资源。' },
      { id: 'management-10', prompt: '项目预算定为 1000 元，实际支出 1200 元。负责人比较差额并纠正安排，主要在做什么？', options: ['招聘', '控制', '制定愿景', '市场细分'], answer: 1, explanation: '控制以既定标准为参照，测量实际结果并采取调整。比较差额与纠正正符合这项职能。' },
      { id: 'management-11', prompt: '部门经理对员工分派任务，但要求每个动作都先由经理批准。若要真正授权，最直接的改进是？', options: ['只把任务拆得更细', '完全取消对结果的责任', '明确任务边界并授予相应决策权限', '只提高汇报频率'], answer: 2, explanation: '授权让受托者在约定范围内作必要决定，同时保留对结果和权限边界的责任。' },
      { id: 'management-12', prompt: '产品单价 50 元、单位变动成本 30 元、固定成本 1000 元，盈亏平衡销量是多少？', options: ['20 件', '34 件', '100 件', '50 件'], answer: 3, explanation: '每售一件用于覆盖固定成本的贡献为 50−30=20 元。盈亏平衡时 20Q=1000，故 Q=50。' },
      { id: 'management-13', prompt: '一批物资每天消耗 30 件，从下单到到货需 4 天，另留 20 件安全库存。库存降到多少时应下单？', options: ['140 件', '120 件', '100 件', '50 件'], answer: 0, explanation: '再订货点为交货期内的预计耗用量加安全库存，即 30×4+20=140 件。' },
      { id: 'management-14', prompt: '商店把消费者按通勤、旅行、户外运动三类使用场景划分。这主要属于什么？', options: ['市场定位', '市场细分', '价格歧视', '产品淘汰'], answer: 1, explanation: '按需要或行为特征把消费者划分为组，是市场细分。定位则是决定希望产品在所选客户心中占据什么位置。' }
    ],
    english: [
      { id: 'english-9', prompt: '选出填空句：Neither the students nor the teacher ___ ready.', options: ['are', 'is', 'be', 'have'], answer: 1, explanation: 'neither…nor… 连接主语时，谓语通常与靠近它的主语一致。teacher 为单数，因此用 is。' },
      { id: 'english-10', prompt: '选出保持原意的被动句：They completed the report yesterday.', options: ['The report is completed yesterday.', 'The report completed them yesterday.', 'The report was completed yesterday.', 'The report has completed yesterday.'], answer: 2, explanation: '原句为一般过去时。把宾语 report 提到主语位置，使用 was 加过去分词 completed。' },
      { id: 'english-11', prompt: '选出填空句：The book, ___ I borrowed yesterday, is on the desk.', options: ['that', 'where', 'who', 'which'], answer: 3, explanation: '逗号隔开的是非限定性定语从句，先行词是物，关系代词作 borrowed 的宾语，用 which。' },
      { id: 'english-12', prompt: '选出填空句：By the time we arrived, the train ___.', options: ['had left', 'leaves', 'will leave', 'is leaving'], answer: 0, explanation: 'arrived 是过去的时间参照，离站发生在到达之前，使用过去完成时 had left。' },
      { id: 'english-13', prompt: '哪种写法把原意「因为下雨，比赛取消了」表达完整且语法正确？', options: ['Because it rained, so the match was canceled.', 'The match was canceled because it rained.', 'The match was canceled despite it rained.', 'It rained because the match was canceled.'], answer: 1, explanation: 'because 后接完整原因从句，因果方向也正确。英语通常无需与 so 同时标记同一个原因与结果。' },
      { id: 'english-14', prompt: '读句子：The library opens at ten on weekends, two hours later than on weekdays. 工作日几点开门？', options: ['10:00', '12:00', '8:00', '无法判断'], answer: 2, explanation: '周末 10 点开门，且比工作日晚 2 小时，所以工作日 10−2=8 点开门。' }
    ],
    humanities: [
      { id: 'humanities-9', prompt: '比较两份史料时，一份为当年参与者的日记，一份为几十年后编写的教科书。哪一份属于一手史料？', options: ['后来编写的教科书', '两份均为二手史料', '当年参与者的日记', '只看谁篇幅更长'], answer: 2, explanation: '一手史料直接产生于所研究的时期或事件。日记记录了当事人的观察，解读时仍要留意作者立场。' },
      { id: 'humanities-10', prompt: '以史料论证某一事件时，两家报纸对同一天的到场人数记载不同，最适合怎样处理？', options: ['取数字较大的作为定论', '选择与自己结论相符的数字', '将两数相加当作实际人数', '查证统计口径与信息来源，再找其他材料互证'], answer: 3, explanation: '记载差异可能来自统计范围、来源和立场，交叉验证可帮助解释差异并标示不确定性。' },
      { id: 'humanities-11', prompt: '《论语》中「学而不思则罔，思而不学则殆」强调什么关系？', options: ['学习与思考应相互配合', '记忆可以替代思考', '只靠反省就能获得知识', '先有结论再找知识印证'], answer: 0, explanation: '上半句说明只学不想容易迷惑，下半句说明只想不学容易陷入困境，合起来强调学思结合。' },
      { id: 'humanities-12', prompt: '「两岸青山相对出」中的「出」让静止的山仿佛向视野中浮现，这种效果与什么最相关？', options: ['山体真实移动', '行舟中的视点变化', '季节变化', '两座山同高'], answer: 1, explanation: '观察者乘舟移动，远近景物相对位移，诗句把随视点逐渐显现的山写出了动感。' },
      { id: 'humanities-13', prompt: '把「人人都这么说」当作某事必然正确的理由，论证主要缺了什么？', options: ['更多相同的转述', '更肯定的语气', '能直接支持结论的证据', '更长的结论'], answer: 2, explanation: '流行说法说明多人持有该看法。验证事实仍需要原始材料、可检验的观察或其他相关证据。' },
      { id: 'humanities-14', prompt: '史家用某年的物价、工钱和市场交易情况解释普通人的生活水平。这最直接属于哪一研究视角？', options: ['古文字字形演变', '文学修辞分析', '人物肖像鉴定', '社会经济史'], answer: 3, explanation: '研究关注收入、物价和交易如何影响群体生活，证据和问题均属于社会经济史。' }
    ],
    law: [
      { id: 'law-9', prompt: '双方用能够随时调取查看的电子邮件确认合同内容。按民法典，这种形式可视为什么？', options: ['只能视为口头形式', '当然属于公证形式', '既无书面形式也无其他形式', '书面形式'], answer: 3, explanation: '民法典第四百六十九条把能够有形表现内容并可随时调取查用的数据电文视为书面形式。' },
      { id: 'law-10', prompt: '商家使用预先拟好的格式合同，其中一项条款关系顾客的重大利益。提供方应如何处理？', options: ['以合理方式提示对方注意，并按对方要求说明', '只在自己存档的版本里标记', '等履行结束后再说明', '删除顾客询问该条款的权利'], answer: 0, explanation: '民法典第四百九十六条要求格式条款的提供方合理提示重大利害关系条款，并依对方要求作说明。' },
      { id: 'law-11', prompt: '双方在合同中明确约定交货数量和期限。一般情况下，当事人应如何履行？', options: ['单方自由修改期限', '按约定全面履行', '只需履行自己认为重要的部分', '让对方重新证明合同存在才履行'], answer: 1, explanation: '民法典第五百零九条要求当事人按照约定全面履行自己的义务，义务包括双方已明确约定的交货数量和时间。' },
      { id: 'law-12', prompt: '合同一方交货不符合约定，另一方要求依法继续履行或赔偿损失。这类请求主要属于什么责任？', options: ['刑事责任', '行政处罚', '违约责任', '婚姻家庭责任'], answer: 2, explanation: '民法典第五百七十七条将继续履行、采取补救措施或赔偿损失列为违反合同义务时的责任形式。' },
      { id: 'law-13', prompt: '甲因过失损坏乙的设备且造成损失，题目适用一般过错责任规则。甲主要承担哪类责任？', options: ['刑事处罚自动成立', '违约责任自动成立', '只能承担道德责任', '侵权责任'], answer: 3, explanation: '民法典第一千一百六十五条确立一般过错责任，因过错侵害他人民事权益并造成损害时，应承担侵权责任。' },
      { id: 'law-14', prompt: '依民法典，所有权的基本权能包括什么？', options: ['占有、使用、收益和处分', '仅占有和使用', '仅收益和处分', '仅订约和索赔'], answer: 0, explanation: '民法典第二百四十条列明，所有权人对自己的动产或不动产依法享有占有、使用、收益和处分的权利。' }
    ],
    sports: [
      { id: 'sports-9', prompt: '标准篮球比赛中，从三分线外合法出手并投中，计几分？', options: ['3 分', '1 分', '2 分', '4 分'], answer: 0, explanation: '得分根据出手时的位置判定。位于三分区域且没有踩线的投篮命中计三分。' },
      { id: 'sports-10', prompt: '田径接力中，队员传递接力棒时最需要遵守下列哪项条件？', options: ['只要喊到队友名字就可在任意位置交接', '在规定的接力区内完成交接', '把接力棒抛给下一棒', '只在终点后交接'], answer: 1, explanation: '接力的传棒须在规定的接力区内完成，确保交接按共同规则进行。' },
      { id: 'sports-11', prompt: '比赛还有五分钟，想活动关节并逐步提高体温。哪种安排更适合热身？', options: ['立刻全速冲刺', '一直坐着等待', '低强度慢跑后做动态活动', '先进行高强度力竭训练'], answer: 2, explanation: '热身通常先从低强度活动开始，并加入与项目相关的动态动作，逐步过渡到比赛强度。' },
      { id: 'sports-12', prompt: '为便于比较同一人一周内的静息心率，哪种记录方法更合适？', options: ['每天挑最大的一次读数', '跑完步立即测量', '每天更换测量姿势和时段', '每天在相近时段以相同的安静姿势测量'], answer: 3, explanation: '相近时段和姿势可减少活动和测量条件造成的波动，使记录更可比。' },
      { id: 'sports-13', prompt: '队伍在同样的跑道用 12 分钟匀速跑完 2 km，平均配速是多少？', options: ['6 分钟/公里', '4 分钟/公里', '10 分钟/公里', '24 分钟/公里'], answer: 0, explanation: '配速是每单位距离用时，12 分钟除以 2 公里，得到每公里 6 分钟。' },
      { id: 'sports-14', prompt: '运动记录上写着先训练、随后留出休整时间以便下次恢复状态。这最能说明什么？', options: ['训练强度每天都应递增', '恢复时间是训练安排的一部分', '每次训练都应达到极限', '只有比赛日才需要计划'], answer: 1, explanation: '合理安排恢复有助于维持后续训练质量。记录强调训练之间的恢复时段。' }
    ],
    general: [
      { id: 'general-9', prompt: '想展示同一个社团过去 12 个月的报名人数变化，优先选哪类图表？', options: ['只显示全年合计的数字卡', '折线图', '不标时间顺序的饼图', '组织架构图'], answer: 1, explanation: '折线图沿时间轴连接各月数据，可以观察趋势、峰值和下降时段。' },
      { id: 'general-10', prompt: '表格中有 200 条问卷记录，其中同一份答卷被导入两次。计算人数前先做什么？', options: ['把所有数值乘二', '找不到原作者就整表作废', '依据答卷唯一标识识别并去重', '随意删掉最后一行'], answer: 2, explanation: '确认两行是否对应同一提交，再按稳定标识去重，可避免重复计数和误删真实答卷。' },
      { id: 'general-11', prompt: '研究报告的网页可能会更新。为了让别人找到你参考的版本，应记录什么？', options: ['只写看过某网站', '只记浏览器名称', '只保存网页颜色', '作者或机构、网页标题、网址，以及发布日期或访问日期'], answer: 3, explanation: '可追溯引用需要识别页面和来源，并用日期标明版本或访问时间。' },
      { id: 'general-12', prompt: '某问卷有 40 人参与，10 人未回答一道多选题。若报告该题在已作答者中的选择率，分母应是多少？', options: ['30 人', '10 人', '40 人', '取所有选项的人次之和'], answer: 0, explanation: '口径是已回答该题的人，分母为 40−10=30，多选不改变作答人数。' },
      { id: 'general-13', prompt: '校园小组共享一份调查表，希望成员只查看，只有负责人可以修改。最适合做什么？', options: ['把所有人都设为编辑者', '为普通成员分配查看权限，给负责人编辑权限', '用群公告代替权限设置', '将文件对互联网所有人开放编辑'], answer: 1, explanation: '按职责分配查看与编辑权限可以让成员获取必要信息，又降低误修改的概率。' },
      { id: 'general-14', prompt: '同学引用一张饼图说「四项互斥且覆盖全部样本」，但四个比例相加为 124%。先核对什么？', options: ['把差额平均扣掉', '把百分号全部删除', '是否使用了同一个分母以及类别是否存在重叠', '仅更换图表配色'], answer: 2, explanation: '互斥且覆盖总体的比例在统一分母下应合计约 100%。124% 提示统计口径、重叠或计算有问题。' }
    ],
    transport: [
      { id: 'transport-7', prompt: '从甲到乙的两条列车线路分别要 35 分钟和 42 分钟。前者还需换乘等待 12 分钟，后者直达。哪条总耗时更短？', options: ['35 分钟的换乘线路', '两条同样长', '42 分钟的直达线路', '应只比较发车间隔'], answer: 2, explanation: '总耗时包括行车和等待。换乘线路为 35+12=47 分钟，直达 42 分钟，更短。' },
      { id: 'transport-8', prompt: '公共汽车额定承载 80 人，一个区间内实际载客 60 人。该区间的载客率是？', options: ['25%', '133%', '60%', '75%'], answer: 3, explanation: '载客率等于实际载客量除以额定承载量，60/80=75%。' },
      { id: 'transport-9', prompt: '线路按 10 分钟等间隔发车，乘客在间隔内均匀到站且车无延误。平均等候多久？', options: ['5 分钟', '10 分钟', '2 分钟', '0 分钟'], answer: 0, explanation: '等候时间均匀分布在 0～10 分钟之间，取区间均值得 5 分钟。' },
      { id: 'transport-10', prompt: '两辆货车各运送 8 t，运输距离分别为 20 km 和 30 km。总货物周转量为？', options: ['160 t·km', '400 t·km', '240 t·km', '800 t·km'], answer: 1, explanation: '周转量按每批货物的质量乘对应运距后相加，即 8×20+8×30=400 t·km。' },
      { id: 'transport-11', prompt: '一个信号周期内，单车道绿灯有效时长为 30 秒，共放行 15 辆。按相同的放行速率折算，每小时绿灯可放行多少辆？', options: ['900 辆', '450 辆', '1800 辆', '5400 辆'], answer: 2, explanation: '有效绿灯放行速率为 15/30=0.5 辆/秒。乘 3600 得到每小时有效绿灯内可放行 1800 辆。' },
      { id: 'transport-12', prompt: '一项调查共记录 200 次出行，其中公交 60 次、地铁 40 次，其余为非公共交通。按出行次数，公共交通方式分担率是？', options: ['30%', '20%', '100%', '50%'], answer: 3, explanation: '先把公共交通的两类出行相加，共 60+40=100 次。再以全部出行为分母，100/200=50%。' }
    ],
    civil: [
      { id: 'civil-7', prompt: '土样总体积为 0.8 m³，其中孔隙体积为 0.2 m³。孔隙率是多少？', options: ['33.3%', '75%', '80%', '25%'], answer: 3, explanation: '孔隙率的分母为总体积，0.2/0.8=25%。孔隙比才以固体颗粒体积为分母。' },
      { id: 'civil-8', prompt: '柱上轴向荷载为 240 kN，均匀传到面积为 2 m² 的基础底面。平均基底压力为？', options: ['120 kPa', '480 kPa', '24 kPa', '240 kPa'], answer: 0, explanation: '把荷载除以承压面积，240/2=120 kN/m²。1 kN/m²=1 kPa，得到 120 kPa。' },
      { id: 'civil-9', prompt: '无侧向支撑的细长压杆承受轴向压缩时，最需要警惕哪种失效？', options: ['拉伸断裂', '整体屈曲', '液化', '材料熔化'], answer: 1, explanation: '细长杆受压时可能先发生侧向失稳。截面应力即使未达到材料压坏强度，整体也可能屈曲。' },
      { id: 'civil-10', prompt: '矩形基础平面为 6 m×4 m，整块涂防水层且不计损耗。需要覆盖的面积是多少？', options: ['20 m²', '10 m²', '24 m²', '48 m²'], answer: 2, explanation: '矩形平面面积是长乘宽，6×4=24 m²。2×(6+4) 算的是周长。' },
      { id: 'civil-11', prompt: '土样湿质量为 120 g，烘干后质量为 100 g。含水率按干土质量为分母是多少？', options: ['16.7%', '83.3%', '120%', '20%'], answer: 3, explanation: '水质量为 120−100=20 g，含水率为水质量除以干土质量，即 20/100=20%。' },
      { id: 'civil-12', prompt: '某均质砖墙传热，其他条件相同、导热系数不变时，将墙厚加倍，单位面积热阻怎样变化？', options: ['增至原来的 2 倍', '减半', '不变', '增至原来的 4 倍'], answer: 0, explanation: '均质墙层的单位面积热阻为厚度除以导热系数。导热系数不变时，热阻与厚度成正比。' }
    ],
    mechanical: [
      { id: 'mechanical-7', prompt: '液压装置小活塞面积 2 cm²、大活塞面积 20 cm²。忽略损失，小活塞加力 30 N 时，大活塞能输出多少力？', options: ['300 N', '3 N', '30 N', '60 N'], answer: 0, explanation: '按帕斯卡原理两处压强相同，力与活塞面积成正比。30×20/2=300 N。' },
      { id: 'mechanical-8', prompt: '螺距为 2 mm 的单线丝杠转 5 圈，螺母轴向移动多远？', options: ['2.5 mm', '10 mm', '5 mm', '20 mm'], answer: 1, explanation: '单线丝杠的导程等于螺距。每圈前进 2 mm，五圈一共移动 10 mm。' },
      { id: 'mechanical-9', prompt: '理想定滑轮只用于改变用力方向，挂 100 N 的重物保持静止，绳的自由端需要拉多大力？', options: ['50 N', '200 N', '100 N', '0 N'], answer: 2, explanation: '同一根理想绳的张力处处相等。定滑轮不改变所需张力，重物平衡要求拉力等于 100 N。' },
      { id: 'mechanical-10', prompt: '对轴进行车削时，工件的主要运动是什么？', options: ['沿机床导轨往复运动', '随刀具一起平移', '绕刀具公转', '绕自身轴线旋转'], answer: 3, explanation: '车削的主运动通常是工件旋转，刀具相对工件作进给运动，从而切除材料。' },
      { id: 'mechanical-11', prompt: '轴主要承受垂直于轴线的载荷，且转速较高。按本题主载荷方向优先选哪类普通轴承？', options: ['径向轴承', '只承受轴向力的推力轴承', '只用于静止件的刚性接头', '滑动导轨'], answer: 0, explanation: '垂直于轴线的是径向载荷，径向轴承专门用于承担此类主要受力。' },
      { id: 'mechanical-12', prompt: '钢制零件耐磨表面希望硬、心部仍需韧性。在下列工艺目标中，哪项最合适？', options: ['整个零件软化到相同程度', '表层硬化并保持心部韧性', '只抛光以减小尺寸', '让表面和心部都变脆'], answer: 1, explanation: '表层硬化针对磨损最集中的表面，可兼顾心部抗冲击需求。' }
    ],
    electrical: [
      { id: 'electrical-7', prompt: '12 V 理想电源串联两个相同的 6 Ω 电阻。只测其中一个电阻两端的电压，读数是？', options: ['12 V', '6 V', '3 V', '0 V'], answer: 1, explanation: '串联总电阻为 12 Ω，电流为 1 A。每个电阻的压降 I×6 Ω=6 V。' },
      { id: 'electrical-8', prompt: '节点有 2 A 和 3 A 两路电流流入，另一路 1 A 流出。若只有一条其余流出支路，其电流是多少？', options: ['6 A', '5 A', '4 A', '1 A'], answer: 2, explanation: '按基尔霍夫电流定律，流入与流出总量相等。未知流出电流为 2+3−1=4 A。' },
      { id: 'electrical-9', prompt: '额定功率 200 W 的设备以该功率运行 3 小时，耗电量是多少？', options: ['0.2 kWh', '6 kWh', '600 kWh', '0.6 kWh'], answer: 3, explanation: '耗电量是功率乘时间。把 200 W 换成 0.2 kW，0.2×3=0.6 kWh。' },
      { id: 'electrical-10', prompt: '配电支路因负载过大出现过电流，希望设备自动断开。哪类器件可承担这项保护？', options: ['带过流保护的断路器', '普通电压表', '降压变压器', '固定电容'], answer: 0, explanation: '过流断路器监测电流异常并断开回路，其他列出的器件没有这一开断保护功能。' },
      { id: 'electrical-11', prompt: '理想单相交流电压是正弦波，峰值为 100√2 V。有效值为多少？', options: ['50 V', '100 V', '100√2 V', '200 V'], answer: 1, explanation: '正弦量的有效值是峰值除以 √2，因此得到 100 V。' },
      { id: 'electrical-12', prompt: '示波器观测一个信号时，两个相同斜率的连续上升过零点相隔 20 ms。该信号的频率是？', options: ['20 Hz', '5 Hz', '50 Hz', '100 Hz'], answer: 2, explanation: '相邻同向过零点相隔一个周期。T=20 ms=0.02 s，f=1/T=50 Hz。' }
    ],
    communication: [
      { id: 'communication-7', prompt: '四电平符号以 2 kBd 发出，忽略纠错和额外开销。原始比特率为？', options: ['2 kb/s', '8 kb/s', '4 kb/s', '1 kb/s'], answer: 2, explanation: '四个状态可编码 log₂4=2 比特。每秒 2000 个符号，原始速率为 4000 比特/秒。' },
      { id: 'communication-8', prompt: '一条数字链路有 10 mW 信号功率、0.1 mW 噪声功率。信噪比以 dB 表示是多少？', options: ['10 dB', '100 dB', '40 dB', '20 dB'], answer: 3, explanation: '功率比为 10/0.1=100。功率比用 10·log₁₀ 表示，得到 20 dB。' },
      { id: 'communication-9', prompt: '采用偶校验，四个数据位为 1、0、1、1。须追加的校验位是？', options: ['1', '0', '2', '这组数据无需校验位'], answer: 0, explanation: '数据中有三个 1。追加一个 1 后变成四个 1，总数为偶数。' },
      { id: 'communication-10', prompt: '在时分复用中，两路数字数据共用一个物理信道。接收端主要凭什么区分两路数据？', options: ['知道各数据使用的不同载频', '知道各数据占用的时隙', '知道哪路功率最大', '只看数据包长度'], answer: 1, explanation: '时分复用用不同时间槽传输不同数据流，接收端按已约定的时隙及同步信息拆分。' },
      { id: 'communication-11', prompt: '一个 1200 bit 数据包以 6000 bit/s 在理想链路上发送。忽略传播和排队，发送时延为？', options: ['5 s', '0.02 s', '0.2 s', '7.2 s'], answer: 2, explanation: '发送时延为数据量除以链路比特率，1200/6000=0.2 s。' },
      { id: 'communication-12', prompt: '只希望保留低于截止频率的慢变化成分，并抑制高频噪声，应选择什么滤波器？', options: ['高通滤波器', '只阻带中心的带阻滤波器', '鉴幅检波器', '低通滤波器'], answer: 3, explanation: '低通滤波器主要让截止频率以下的频率成分通过，并衰减较高频率。' }
    ],
    software: [
      { id: 'software-7', prompt: '一个输入字段接受 1～100 的整数。若比较合法下限和刚低于下限的一对输入，应选？', options: ['1 和 2', '99 和 100', '50 和 51', '0 和 1'], answer: 3, explanation: '下限边界是 1。测试刚好在下限和刚越界的行为，应比较 1 与 0。' },
      { id: 'software-8', prompt: '团队修完搜索空结果崩溃的问题后，又运行之前通过的搜索测试。后一次执行主要属于什么？', options: ['回归测试', '代码封版', '界面原型评审', '容量规划'], answer: 0, explanation: '回归测试检查改动是否破坏原先能工作的功能。复现原始缺陷是否修好属于确认测试。' },
      { id: 'software-9', prompt: '某个全局函数的测试启动慢，因为每次计算税费都依赖线上支付接口。最合适的单元测试改造是？', options: ['单纯增加超时上限', '把外部接口作为可替换依赖，测试时提供本地替身', '每次都在生产环境触发支付', '忽略所有接口响应'], answer: 1, explanation: '用可替换依赖隔离外部系统，可针对输入与返回值验证本地逻辑，并让单测稳定独立。' },
      { id: 'software-10', prompt: '两位开发者各自修改同一函数的同一行并提交到不同 Git 分支。合并工具报告冲突后，下一步通常是？', options: ['重跑合并直到自动消失', '删除整个仓库', '检查双方修改，确定合并内容后标记已解决', '同时保留冲突标记后正式发布'], answer: 2, explanation: '同一位置的修改可能无法自动兼容。人工确认正确行为并处理冲突后，再标记解决和完成合并。' },
      { id: 'software-11', prompt: '系统的要求是「页面应在 95% 的请求中于 300 ms 内响应」。这主要是哪一类需求？', options: ['界面配色需求', '功能操作步骤', '对数据库产品的选型要求', '性能需求'], answer: 3, explanation: '该条件约束响应时延分布，属于可测量的非功能性能需求。' },
      { id: 'software-12', prompt: '一个用户能通过搜索页打开别人的私有文档，后端未核对该用户能否阅读文档。修复该功能，关键验证应放在哪里？', options: ['服务端检查当前用户对每份文档的访问权限', '把前端按钮改名', '只要求文档标题更长', '仅调整列表排序'], answer: 0, explanation: '服务端访问控制应基于用户和目标文档进行授权，客户端上的显示限制无法替代权限校验。' }
    ],
    economics: [
      { id: 'economics-7', prompt: '某国当年实际产出不变，物价普遍上升。名义 GDP 与实际 GDP 通常如何变化？', options: ['名义 GDP 上升，实际 GDP 不变', '两者都随物价上涨', '名义不变，实际下降', '名义下降，实际不变'], answer: 0, explanation: '名义 GDP 用当期价格衡量，实际 GDP 用基期价格衡量。产出不变时单纯涨价只推高名义值。' },
      { id: 'economics-8', prompt: '按题设口径，就业人口 90 人、正在寻找工作的失业人口 10 人，另有 20 人未参与劳动力市场。失业率为？', options: ['8.3%', '10%', '20%', '11.1%'], answer: 1, explanation: '劳动力人口包含就业者和失业者，为 100 人；未参与者不计入分母。失业率 10/100=10%。' },
      { id: 'economics-9', prompt: '其他条件不变，政府把价格上限设在市场均衡价格以下，通常出现什么？', options: ['供给量大于需求量', '供需仍恰好相等', '需求量大于供给量', '需求量必然为零'], answer: 2, explanation: '在低于均衡点的受限价格下，消费者想买得更多，生产者愿意供给更少，因此通常出现短缺。' },
      { id: 'economics-10', prompt: '某人愿为一杯咖啡支付 25 元，实际支付 18 元。该次购买的消费者剩余为？', options: ['18 元', '25 元', '43 元', '7 元'], answer: 3, explanation: '消费者剩余是最高愿付价格减去实际支付价格，25−18=7 元。' },
      { id: 'economics-11', prompt: '某工厂排放对附近居民造成损害，但产品价格没有把损害成本计入。这是什么？', options: ['负外部性', '正外部性', '完全竞争必然均衡', '沉没成本'], answer: 0, explanation: '旁观居民承担了生产带来的额外成本，却未通过交易得到补偿，属于负外部性。' },
      { id: 'economics-12', prompt: '自动化设备使同样投入能生产更多产品。在竞争市场且其他条件不变时，供给曲线通常怎样移动？', options: ['向左移动', '向右移动', '沿原曲线向上移动', '需求曲线一定右移'], answer: 1, explanation: '效率提高降低单位产出的资源需求，使企业在相同价格下愿意供给更多，供给曲线右移。' }
    ],
    finance: [
      { id: 'finance-7', prompt: '投资组合有 60% 配置债券、40% 配置股票，分别获得 4% 和 12% 的收益。组合收益率是多少？', options: ['8.0%', '7.2%', '4.8%', '16.0%'], answer: 1, explanation: '用期初权重加权求和，0.6×4%+0.4×12%=7.2%。' },
      { id: 'finance-8', prompt: '一张面值 1000 元、票面利率 6% 的债券当前成交价 960 元。以年票息除以市价计算，当期收益率是？', options: ['6.00%', '6.40%', '6.25%', '4.17%'], answer: 2, explanation: '年票息是 1000×6%=60 元，以市价为分母，60/960=6.25%。这一口径不含到期价差。' },
      { id: 'finance-9', prompt: '投资一年名义收益率为 5%，同期通胀率为 2%。用费雪关系式计算，实际收益率约为？', options: ['7.00%', '3.50%', '5.10%', '2.94%'], answer: 3, explanation: '用 (1+名义收益率)/(1+通胀率)−1，得到 1.05/1.02−1≈2.94%。' },
      { id: 'finance-10', prompt: '某项目现在付出 100 元，一年后收到 110 元，折现率 5%。项目的净现值约为？', options: ['4.76 元', '10 元', '5.50 元', '104.76 元'], answer: 0, explanation: '把未来 110 元先折现到现在，110/1.05≈104.76 元，再减初始投入 100 元。' },
      { id: 'finance-11', prompt: '认购期权执行价 50 元。到期时标的价格 56 元，无需计入权利金，则每份期权到期价值为？', options: ['0 元', '6 元', '50 元', '56 元'], answer: 1, explanation: '认购期权给持有人以 50 元买入市价 56 元资产的权利，到期价值为 max(56−50,0)=6 元。' },
      { id: 'finance-12', prompt: '在其他条件相近时，一只固定利率债券的久期比另一只更长，市场利率发生小幅变动时，久期较长者的价格通常怎样？', options: ['变动幅度更小', '完全不变', '变动幅度更大', '任何时候都同比例同向上涨'], answer: 2, explanation: '久期衡量债券价格对收益率小幅变化的敏感程度。其他条件相近时，久期较长的价格反应通常更大。' }
    ],
    accounting: [
      { id: 'accounting-7', prompt: '企业以银行存款支付 2000 元取得办公设备，设备符合固定资产确认条件。哪项记录正确？', options: ['借记银行存款，贷记固定资产', '借记管理费用，贷记应收账款', '借记固定资产，贷记银行存款', '借记固定资产，贷记营业收入'], answer: 2, explanation: '设备与存款均属于资产。设备增加记借方，存款减少记贷方，两边金额均为 2000 元。' },
      { id: 'accounting-8', prompt: '客户预付 1200 元购买以后才提供的服务，企业尚未提供服务。此时通常怎样处理？', options: ['立即全部确认服务收入', '计入固定资产折旧', '记为坏账损失', '确认合同负债'], answer: 3, explanation: '企业先收到钱，同时仍有提供约定服务的义务。履约之前通常确认合同负债，履约后才转为收入。' },
      { id: 'accounting-9', prompt: '同一批存货先购入 10 件、每件 8 元，再购入 10 件、每件 12 元。若采用全月一次加权平均法，单位成本为？', options: ['10 元', '8 元', '12 元', '20 元'], answer: 0, explanation: '可供发出的总成本为 10×8+10×12=200 元，共 20 件，平均 10 元/件。' },
      { id: 'accounting-10', prompt: '客户原欠企业 500 元，今天全额转入企业银行账户。该收款主要影响哪两个科目？', options: ['银行存款增加，应付账款增加', '银行存款增加，应收账款减少', '营业收入必然再增加，银行存款减少', '固定资产增加，应收账款增加'], answer: 1, explanation: '收款把一项应收款变为银行存款，两项资产一增一减。已经确认过的收入不重复确认。' },
      { id: 'accounting-11', prompt: '存货账面成本为 600 元，期末可变现净值为 520 元。按成本与可变现净值孰低计量，应计提多少跌价准备？', options: ['0 元', '520 元', '80 元', '600 元'], answer: 2, explanation: '期末按低者 520 元计量，原成本 600 元的差额 600−520=80 元计入跌价准备。' },
      { id: 'accounting-12', prompt: '试算平衡显示借贷总额相等，后来发现某笔交易整体遗漏。为什么平衡表没有发现？', options: ['遗漏交易一定会让贷方合计翻倍', '所有遗漏都会自动补记', '试算平衡逐笔检查了交易与凭证', '借方和贷方同时遗漏相同金额，合计仍相等'], answer: 3, explanation: '试算平衡检查总额相等。整项漏记、两边同额记错等情况也可能使总额仍相等。' }
    ],
    chemistry: [
      { id: 'chemistry-7', prompt: '将 100 mL、浓度为 2.0 mol/L 的溶液加水至总体积 500 mL。假设溶质不损失，稀释后浓度为？', options: ['0.20 mol/L', '1.0 mol/L', '10 mol/L', '0.40 mol/L'], answer: 3, explanation: '稀释前后溶质的物质的量不变。由 c₁V₁=c₂V₂，得 c₂=2.0×100/500=0.40 mol/L。' },
      { id: 'chemistry-8', prompt: '反应式为 2H₂+O₂→2H₂O。氢气过量时，3 mol 氧气最多生成多少水？', options: ['6 mol', '3 mol', '2 mol', '1.5 mol'], answer: 0, explanation: '配平后的系数给出反应物与生成物的物质的量之比。每 1 mol 氧气生成 2 mol 水，故生成 6 mol。' },
      { id: 'chemistry-9', prompt: '在 H₂SO₄ 中，氢的氧化数按 +1、氧按 −2 计，硫的氧化数为？', options: ['+4', '+6', '−2', '+8'], answer: 1, explanation: '中性分子的氧化数代数和为零。设硫为 x，则 2×(+1)+x+4×(−2)=0，得到 x=+6。' },
      { id: 'chemistry-10', prompt: '向一个达到平衡的可逆反应中加入催化剂，且温度等条件不变。新的平衡组成怎样？', options: ['只增加生成物', '只增加反应物', '保持不变', '平衡消失'], answer: 2, explanation: '催化剂为正、逆反应提供更快的路径，影响到达平衡的速度，平衡常数和最终组成由相同热力学条件决定。' },
      { id: 'chemistry-11', prompt: '一块不溶于水的固体颗粒混在水中，希望回收固体，优先用哪种常见分离方法？', options: ['蒸馏水蒸气', '滴定', '冷凝气相', '过滤'], answer: 3, explanation: '过滤依靠滤材让液体通过、截留较大的不溶颗粒，适合此类固液混合物。' },
      { id: 'chemistry-12', prompt: '一份反应的焓变 ΔH 为 −80 kJ/mol，这表示反应在题设条件下有什么热效应？', options: ['每摩尔反应放出约 80 kJ 热量', '每摩尔反应吸收约 80 kJ 热量', '反应没有热效应', '反应一定在室温下瞬间完成'], answer: 0, explanation: '在恒压且只有体积功的条件下，焓变对应体系的热量变化。负号表示体系向外放热，无法用它判定反应速度。' }
    ],
    ai: [
      { id: 'ai-7', prompt: '某二分类器的精确率为 0.75，召回率为 0.60，F1 分数约为？', options: ['0.667', '0.675', '0.450', '0.900'], answer: 0, explanation: 'F1 是精确率和召回率的调和平均。2×0.75×0.60/(0.75+0.60)≈0.667。' },
      { id: 'ai-8', prompt: '把图片随机划分成训练集和测试集，同一张图的裁剪版同时出现在两边，会产生什么问题？', options: ['得到更严格的独立测试', '数据泄漏，测试效果可能被高估', '自动解决模型欠拟合', '减少训练集中图片的数量'], answer: 1, explanation: '训练时见过与测试样本高度相关的信息，测试集就难以评估对真正新样本的泛化能力。应先按原图分组再划分。' },
      { id: 'ai-9', prompt: '原本拟合过度的线性模型加入 L2 正则化，优化目标增加了什么？', options: ['所有预测值的最大值', '惩罚分类标签重复次数', '与权重平方和成比例的惩罚项', '训练集的样本数'], answer: 2, explanation: 'L2 正则化在损失中加入 λ∑wᵢ²，使过大的权重带来更高代价，常用于控制模型复杂度。' },
      { id: 'ai-10', prompt: 'K 近邻取 k=3，按简单多数投票。最近三点标签依次为甲、乙、甲，预测标签是？', options: ['乙', '必须记为未知', '所有类别都预测为真', '甲'], answer: 3, explanation: '三近邻中甲有两票，乙有一票，简单多数投票选甲。' },
      { id: 'ai-11', prompt: '图像原地增加亮度、轻微旋转后，原有类别标签仍适用。把这些变体加入训练集属于什么方法？', options: ['数据增强', '降低样本量', '提高测试集权重', '转成无监督学习'], answer: 0, explanation: '对已有样本应用保留标签含义的合理变换，可以扩展训练样本中出现的变化，称为数据增强。' },
      { id: 'ai-12', prompt: '两个样本的正类概率为 0.45、0.65。采用「概率达到阈值即判正」的规则，阈值由 0.4 提高到 0.6 后，判为正类的样本数怎样变化？', options: ['从 1 个增加到 2 个', '从 2 个减少到 1 个', '始终 2 个', '从 2 个减少到 0 个'], answer: 1, explanation: '阈值为 0.4 时两者都达到标准。提高到 0.6 后，只有 0.65 仍达到标准。' }
    ]
  };

  const QUESTIONS = Object.fromEntries(Object.entries(EXAM_QUESTIONS).map(([subject, questions]) => [
    subject, [...questions, ...PRACTICE_ADDITIONS[subject]]
  ]));

  // 旧版考试只会从题库抽题且不改动选项顺序；保留旧通识题库用于校验已有 examPending 存档。
  const LEGACY_QUESTIONS = {
    general: [
      { id: 'general-1', prompt: '中国近代史通常以哪一事件作为开端？', options: ['甲午战争', '鸦片战争', '辛亥革命', '五四运动'], answer: 1, explanation: '通行的中国近代史分期以 1840 年第一次鸦片战争为开端。' },
      { id: 'general-2', prompt: '五四运动爆发于哪一年？', options: ['1911 年', '1919 年', '1921 年', '1937 年'], answer: 1, explanation: '五四运动于 1919 年 5 月 4 日在北京爆发。' },
      { id: 'general-3', prompt: '北京交通大学的前身是？', options: ['京师大学堂', '铁路管理传习所', '南洋公学', '清华学堂'], answer: 1, explanation: '北京交通大学章程记载，学校前身是 1909 年创办的铁路管理传习所。' },
      { id: 'general-4', prompt: '英文单词 “benefit” 最接近的中文意思是？', options: ['损害', '益处', '义务', '证据'], answer: 1, explanation: 'benefit 作名词表示益处或好处，如 a benefit of exercise。' },
      { id: 'general-5', prompt: '“所有 A 都是 B，有些 B 是 C” 能必然推出？', options: ['所有 A 都是 C', '有些 A 是 C', '有些 A 不是 C', '以上都不能必然推出'], answer: 3, explanation: '已知 A 是 B 的子集，且 B 与 C 有交集，但这个交集既可能包含 A 的元素，也可能全在 A 之外，三个结论都无法确定。' },
      { id: 'general-6', prompt: '论文中引用他人观点时，最重要的学术规范是？', options: ['改写后不必标注', '注明出处', '只引用中文文献', '删掉作者姓名'], answer: 1, explanation: '说明观点来自何处，使读者能够核查。即使换用自己的表述，也应注明原出处。' },
      { id: 'general-7', prompt: '剧烈运动前进行热身的主要目的是？', options: ['增加体重', '降低体温', '减少受伤风险', '提高考试成绩'], answer: 2, explanation: '循序渐进的热身让身体逐步适应运动强度，有助于减少受伤风险。' },
      { id: 'general-8', prompt: '签订合同时，下列哪项通常属于合同必备内容？', options: ['双方姓名或名称', '双方星座', '双方爱好', '双方血型'], answer: 0, explanation: '当事人的姓名或名称用来识别由谁订立合同，通常属于合同基本信息。星座、爱好与血型通常与合同无关。' }
    ]
  };

  const gcd = (a, b) => {
    let x = Math.abs(a), y = Math.abs(b);
    while (y) [x, y] = [y, x % y];
    return x || 1;
  };
  const fraction = (numerator, denominator) => {
    const divisor = gcd(numerator, denominator);
    const n = numerator / divisor, d = denominator / divisor;
    return d === 1 ? String(n) : n + '/' + d;
  };
  const fixed = (value, digits = 2) => {
    const factor = 10 ** digits;
    return String(Math.round(value * factor) / factor);
  };
  const int = (next, min, max) => min + Math.floor(next() * (max - min + 1));
  const choose = (next, values) => values[Math.min(values.length - 1, Math.floor(next() * values.length))];
  const diceWays = (sum) => {
    let count = 0;
    for (let first = 1; first <= 6; first++) {
      const second = sum - first;
      if (second >= 1 && second <= 6) count++;
    }
    return count;
  };
  const shuffle = (options, next) => {
    for (let index = options.length - 1; index > 0; index--) {
      const swap = Math.min(index, Math.floor(next() * (index + 1)));
      [options[index], options[swap]] = [options[swap], options[index]];
    }
    return options;
  };
  function makeChoice(prompt, correct, distractors, next) {
    const answer = String(correct);
    const options = [answer];
    for (const candidate of distractors) {
      const text = String(candidate);
      if (!options.includes(text)) options.push(text);
      if (options.length === 4) break;
    }
    if (options.length < 4) {
      const fractionMatch = answer.match(/^(-?\d+)\/(\d+)$/);
      const numericMatch = answer.match(/^(-?\d+(?:\.\d+)?)(.*)$/);
      if (fractionMatch) {
        let delta = 1;
        while (options.length < 4) {
          const text = fraction(Number(fractionMatch[1]) + delta, Number(fractionMatch[2]));
          if (!options.includes(text)) options.push(text);
          delta = delta > 0 ? -delta : -delta + 1;
        }
      } else if (numericMatch) {
        const base = Number(numericMatch[1]), suffix = numericMatch[2];
        let delta = 1;
        while (options.length < 4) {
          const text = fixed(base + delta, 2) + suffix;
          if (!options.includes(text)) options.push(text);
          delta = delta > 0 ? -delta : -delta + 1;
        }
      } else {
        for (const fallback of ['以上都不对', '条件不足', '无法确定']) {
          if (!options.includes(fallback)) options.push(fallback);
          if (options.length === 4) break;
        }
      }
    }
    shuffle(options, next);
    return { prompt, options, answer: options.indexOf(answer) };
  }
  function fromBank(question, next) {
    const correct = question.options[question.answer];
    return makeChoice(question.prompt, correct, question.options.filter((_, index) => index !== question.answer), next);
  }

  const TOPICS = {
    calculus: [
      (next) => {
        const k = int(next, 2, 9);
        return { prompt: '当 x→0 时，sin(' + k + 'x)/x 的极限是？', correct: String(k), distractors: ['0', '1', String(k * k)], explanation: '把分式写成 k·sin(kx)/(kx)。x 趋于 0 时，后一个因子趋于 1，极限就是系数 k。' };
      },
      (next) => {
        const k = int(next, 2, 5);
        return { prompt: '函数 f(x)=x²e^(' + k + 'x) 的导数是？', correct: 'e^(' + k + 'x)(2x+' + k + 'x²)', distractors: ['2xe^(' + k + 'x)', 'e^(' + k + 'x)(x²+' + k + ')', k + 'x²e^(' + k + 'x)'], explanation: '用乘积法则：先求 (x²)′=2x 和 (e^(kx))′=ke^(kx)，再相加并提取公共因子 e^(kx)，得到 e^(kx)(2x+kx²)。' };
      },
      (next) => {
        const k = int(next, 2, 8), a = int(next, 2, 6);
        return { prompt: '定积分 ∫[0,' + a + '] ' + k + 'x dx 的值是？', correct: fixed(k * a * a / 2, 1), distractors: [fixed(k * a, 1), fixed(k * a * a, 1), fixed(k * a * a / 4, 1)], explanation: '设被积函数为 kx、上限为 a。原函数为 kx²/2，在上、下限代入相减得到 ka²/2。' };
      },
      (next) => {
        const a = int(next, 1, 9);
        return { prompt: '函数 ln(x²+' + a + ') 的导数是？', correct: '2x/(x²+' + a + ')', distractors: ['1/(x²+' + a + ')', '2x', 'x/(x²+' + a + ')'], explanation: '用链式法则。对外层 ln(u) 求导得 1/u，再乘内层 x²+a 的导数 2x，得到 2x/(x²+a)。' };
      },
      (next) => {
        const a = int(next, 2, 6), b = int(next, 1, 5), c = int(next, 1, 5), d = int(next, 2, 6);
        const det = a * d - b * c;
        return { prompt: '矩阵 [[' + a + ',' + b + '],[' + c + ',' + d + ']] 的行列式是？', correct: String(det), distractors: [String(a * d + b * c), String(b * c - a * d), String(a * c - b * d)], explanation: '二阶行列式用主对角线乘积减去副对角线乘积。矩阵两行是 (a,b)、(c,d) 时结果为 ad−bc。' };
      },
      (next) => {
        const a = int(next, 2, 5), n = int(next, 2, 3);
        return { prompt: '函数 f(x)=' + a + 'x^' + n + ' 的导数是？', correct: a * n + 'x^' + (n - 1), distractors: [a + 'x^' + (n - 1), a * n + 'x^' + n, a * n + 'x^' + (n + 1)], explanation: '幂函数求导把原指数 n 乘到原系数 a 上，再将指数减 1，得到 an·x^(n−1)。' };
      }
    ],
    linear: [
      (next) => {
        let a, b, c, d, det;
        do {
          a = int(next, 1, 5); b = int(next, 1, 5); c = int(next, 1, 5); d = int(next, 1, 5);
          det = a * d - b * c;
        } while (det === 0);
        const x = int(next, 1, 5), y = int(next, 1, 5);
        return { prompt: '已知方程组 ' + a + 'x + ' + b + 'y = ' + (a * x + b * y) + '，' + c + 'x + ' + d + 'y = ' + (c * x + d * y) + '，求 x。', correct: String(x), distractors: [String(y), String(x + 1), String(x - 1)], explanation: '把两式写为 ax+by=m、cx+dy=n。第一式乘 d、第二式乘 b 后相减消去 y，得到 x=(md−bn)/(ad−bc)。' };
      },
      (next) => {
        const a = int(next, 1, 6), b = int(next, 1, 6), c = int(next, 1, 6), d = int(next, 1, 6);
        return { prompt: '向量 (' + a + ', ' + b + ') 与 (' + c + ', ' + d + ') 的点积是？', correct: String(a * c + b * d), distractors: [String(a * d + b * c), String(a * c - b * d), String(a + b + c + d)], explanation: '把两个向量相同位置的坐标分别相乘再相加：(a,b)·(c,d)=ac+bd。' };
      },
      (next) => {
        const a = int(next, 2, 7), b = int(next, 1, 6), c = int(next, 1, 6), d = int(next, 2, 7);
        const det = a * d - b * c;
        return { prompt: '矩阵 [[' + a + ',' + b + '],[' + c + ',' + d + ']] 的行列式是？', correct: String(det), distractors: [String(a * d + b * c), String(b * c - a * d), String(a * c + b * d)], explanation: '二阶行列式用主对角线乘积减去副对角线乘积。矩阵两行是 (a,b)、(c,d) 时结果为 ad−bc。' };
      }
    ],
    probability: [
      (next) => {
        const sum = int(next, 2, 12), ways = diceWays(sum);
        return { prompt: '同时掷两枚公平骰子，点数之和为 ' + sum + ' 的概率是？', correct: fraction(ways, 36), distractors: [fraction(ways + 1, 36), fraction(ways - 1, 36), fraction(1, 6)], explanation: '把两个骰子的结果视为有序对，共 6×6=36 种等可能结果。枚举第一个点数 1 到 6，只保留使第二个点数也在 1 到 6 且和为题设值的有序对，再用符合条件的个数除以 36。' };
      },
      (next) => {
        const red = int(next, 2, 9), blue = int(next, 2, 9);
        return { prompt: '袋中有 ' + red + ' 个红球和 ' + blue + ' 个蓝球，随机取 1 个，取到红球的概率是？', correct: fraction(red, red + blue), distractors: [fraction(blue, red + blue), fraction(red, red + blue + 1), fraction(red + 1, red + blue)], explanation: '随机取一个球时每个球等可能。分子取红球个数，分母取红球与蓝球个数之和，再约分。' };
      },
      (next) => {
        const a = int(next, 2, 8), b = int(next, 2, 8);
        return { prompt: '事件 A、B 相互独立，P(A)=' + a + '/10，P(B)=' + b + '/10，P(A 且 B)=？', correct: fraction(a * b, 100), distractors: [fraction(a + b, 10), fraction(a * b, 10), fraction(a + b, 100)], explanation: '独立性意味着一个事件是否发生不改变另一个事件的概率，所以 P(A 且 B)=P(A)×P(B)。' };
      },
      (next) => {
        const values = Array.from({ length: 4 }, () => int(next, 1, 10));
        const sum = values.reduce((total, value) => total + value, 0);
        return { prompt: '数据 ' + values.join('、') + ' 的平均数是？', correct: fixed(sum / 4, 2), distractors: [fixed(sum, 2), fixed(sum / 3, 2), fixed(sum / 5, 2)], explanation: '四个数据等权。先把它们全部相加，再除以数据个数 4。' };
      }
    ],
    statistics: [
      (next) => {
        const values = Array.from({ length: 5 }, () => int(next, 1, 20)).sort((a, b) => a - b);
        return { prompt: '数据 ' + values.join('、') + ' 的中位数是？', correct: String(values[2]), distractors: [String(values[0]), String(values[4]), fixed(values.reduce((sum, value) => sum + value, 0) / 5, 2)], explanation: '把五个数据从小到大排列，取正中间的第三个数。题目中的数据已按升序给出。' };
      },
      (next) => {
        const values = Array.from({ length: 4 }, () => int(next, 1, 10));
        const mean = values.reduce((sum, value) => sum + value, 0) / 4;
        const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 4;
        return { prompt: '数据 ' + values.join('、') + ' 的总体方差是？', correct: fixed(variance, 2), distractors: [fixed(variance * 2, 2), fixed(mean, 2), fixed(Math.max(...values) - Math.min(...values), 2)], explanation: '先求四个数据的算术平均值，再计算每个数据偏离平均值的平方。总体方差等于四个平方偏差之和除以 4。' };
      },
      (next) => {
        const values = Array.from({ length: 5 }, () => int(next, 1, 20));
        return { prompt: '数据 ' + values.join('、') + ' 的极差是？', correct: String(Math.max(...values) - Math.min(...values)), distractors: [String(Math.max(...values) + Math.min(...values)), String(Math.max(...values)), String(Math.min(...values))], explanation: '极差衡量数据的跨度，取最大值减去最小值。' };
      }
    ],
    numerical: [
      (next) => {
        const exact = int(next, 10, 90), error = int(next, 1, 3);
        const approx = exact + (next() < 0.5 ? -error : error);
        return { prompt: '某量的精确值为 ' + exact + '，近似值为 ' + approx + '，绝对误差是？', correct: String(Math.abs(approx - exact)), distractors: [String(Math.abs(approx - exact) + 1), String(Math.abs(approx - exact) + 2), String(exact)], explanation: '绝对误差取近似值与精确值差的绝对值，即 |近似值−精确值|。' };
      },
      (next) => {
        const exact = int(next, 50, 200), error = int(next, 1, 10);
        return { prompt: '精确值 ' + exact + '，绝对误差 ' + error + '，相对误差约为？', correct: fixed(error / exact * 100, 2) + '%', distractors: [fixed(error / exact * 1000, 2) + '%', fixed(error / exact, 2) + '%', fixed(exact / error, 2) + '%'], explanation: '用绝对误差除以精确值的绝对值，再乘 100 转成百分数。' };
      },
      (next) => {
        const base = int(next, 1, 5), values = [base, base + int(next, 1, 3), base + int(next, 4, 8)];
        return { prompt: '近似值 ' + values.join('、') + ' 的极差是？', correct: String(Math.max(...values) - Math.min(...values)), distractors: [String(Math.max(...values) + Math.min(...values)), String(Math.max(...values)), String(Math.min(...values))], explanation: '极差用最大近似值减去最小近似值。' };
      }
    ],
    optimization: [
      (next) => {
        const a = int(next, 2, 9), b = int(next, 1, 8), c = int(next, 5, 12);
        return { prompt: '在约束 x≥0、y≥0、x+y≤' + c + ' 下，最大化 z=' + a + 'x+' + b + 'y，最大值是？', correct: String(Math.max(a, b) * c), distractors: [String((a + b) * c), String(Math.min(a, b) * c), String(a * b * c)], explanation: '两个系数都为正，最大值在 x+y 取上限且全部分配给系数较大的变量时取得。用较大系数乘上限。' };
      },
      (next) => {
        const a = int(next, 2, 9), b = int(next, 1, 8), c = int(next, 5, 12);
        return { prompt: '在约束 x≥0、y≥0、x+y≥' + c + ' 下，最小化 z=' + a + 'x+' + b + 'y，最小值是？', correct: String(Math.min(a, b) * c), distractors: [String(Math.max(a, b) * c), String((a + b) * c), String(a * b * c)], explanation: '两个系数都为正，最小值在 x+y 恰好取下限且全部分配给系数较小的变量时取得。用较小系数乘下限。' };
      }
    ],
    mechanics: [
      (next) => {
        const mass = int(next, 2, 12), acceleration = int(next, 1, 6);
        return { prompt: '质量为 ' + mass + ' kg 的物体受到 ' + (mass * acceleration) + ' N 的合力，加速度是？', correct: acceleration + ' m/s²', distractors: [mass + acceleration + ' m/s²', mass * acceleration + ' m/s²', mass + ' m/s²'], explanation: '牛顿第二定律 F=ma。把题给合力除以质量，单位为 m/s²。' };
      },
      (next) => {
        const time = int(next, 1, 5);
        return { prompt: '忽略空气阻力，物体从静止自由下落 ' + time + ' s 的位移约为（g 取 10 m/s²）？', correct: 5 * time * time + ' m', distractors: [10 * time + ' m', 5 * time + ' m', 10 * time * time + ' m'], explanation: '自由落体从静止开始，s=gt²/2。先将题给时间平方，再乘 g/2=5。' };
      },
      (next) => {
        const mass = int(next, 2, 10), speed = int(next, 2, 8);
        return { prompt: '质量为 ' + mass + ' kg、速度为 ' + speed + ' m/s 的物体，动能是？', correct: fixed(0.5 * mass * speed * speed, 1) + ' J', distractors: [mass * speed + ' J', mass * speed * speed + ' J', fixed(0.5 * mass * speed, 1) + ' J'], explanation: '动能 Eₖ=mv²/2。先将速度平方，再乘质量的一半，单位为 J。' };
      },
      (next) => {
        const force = int(next, 2, 10), distance = int(next, 2, 8), angle = choose(next, [0, 60]);
        const work = angle === 0 ? force * distance : force * distance / 2;
        const distractors = angle === 0 ? [fixed(work / 2, 1) + ' J', '0 J', fixed(force * distance * 0.866, 1) + ' J'] : [force * distance + ' J', '0 J', fixed(force * distance * 0.866, 1) + ' J'];
        return { prompt: '恒力 ' + force + ' N 作用在物体上，位移 ' + distance + ' m，夹角 ' + angle + '°，做功为？', correct: fixed(work, 1) + ' J', distractors, explanation: '将力投影到位移方向，W=F·s·cosθ。夹角 0° 时余弦为 1，60° 时余弦为 1/2。' };
      },
      (next) => {
        const mass = int(next, 2, 10), speed = int(next, 2, 8);
        return { prompt: '质量为 ' + mass + ' kg、速度为 ' + speed + ' m/s 的物体，动量大小是？', correct: mass * speed + ' kg·m/s', distractors: [mass + ' kg·m/s', speed + ' kg·m/s', fixed(0.5 * mass * speed * speed, 1) + ' kg·m/s'], explanation: '动量大小 p=mv，质量乘以速度大小，单位为 kg·m/s。' };
      },
      (next) => {
        const work = int(next, 50, 200), time = int(next, 2, 8);
        return { prompt: '物体在 ' + time + ' s 内做功 ' + work + ' J，平均功率是？', correct: fixed(work / time, 2) + ' W', distractors: [work * time + ' W', fixed(time / work, 2) + ' W', fixed(work / (time * 2), 2) + ' W'], explanation: '用总功除以完成这些功所用的时间，即 P=W/t，单位为瓦特。' };
      }
    ],
    circuits: [
      (next) => {
        const current = int(next, 1, 5), resistance = int(next, 2, 10);
        return { prompt: '电阻 ' + resistance + ' Ω 中通过 ' + current + ' A 电流，两端电压是？', correct: current * resistance + ' V', distractors: [fixed(current / resistance, 2) + ' V', fixed(resistance / current, 2) + ' V', current + resistance + ' V'], explanation: '按欧姆定律 U=IR，将通过电阻的电流乘电阻值，单位为伏特。' };
      },
      (next) => {
        const r1 = choose(next, [10, 20, 30, 40]), r2 = choose(next, [10, 20, 30, 40]);
        return { prompt: '电阻 ' + r1 + ' Ω 与 ' + r2 + ' Ω 并联，等效电阻是？', correct: fixed(r1 * r2 / (r1 + r2), 2) + ' Ω', distractors: [r1 + r2 + ' Ω', r1 * r2 + ' Ω', Math.abs(r1 - r2) + ' Ω'], explanation: '并联各支路电压相同、电流相加。对两个电阻，1/R=1/R₁+1/R₂，整理得 R=R₁R₂/(R₁+R₂)。' };
      },
      (next) => {
        const voltage = int(next, 2, 12), current = int(next, 1, 5);
        return { prompt: '用电器两端电压 ' + voltage + ' V，电流 ' + current + ' A，电功率是？', correct: voltage * current + ' W', distractors: [voltage + current + ' W', fixed(voltage / current, 2) + ' W', fixed(current / voltage, 2) + ' W'], explanation: '电功率 P=UI，同一用电器的端电压乘通过它的电流，单位为瓦特。' };
      },
      (next) => {
        const frequency = int(next, 2, 10), wavelength = int(next, 1, 5);
        return { prompt: '波的频率为 ' + frequency + ' Hz、波长为 ' + wavelength + ' m，波速是？', correct: frequency * wavelength + ' m/s', distractors: [frequency + wavelength + ' m/s', fixed(frequency / wavelength, 2) + ' m/s', fixed(wavelength / frequency, 2) + ' m/s'], explanation: '一个周期内波传播一个波长，故波速 v=fλ。用题给频率乘波长，单位为 m/s。' };
      }
    ],
    measurement: [
      (next) => {
        const base = int(next, 10, 50), values = [base, base + int(next, -3, 3), base + int(next, -3, 3)];
        const sum = values.reduce((total, value) => total + value, 0);
        return { prompt: '三次测量值为 ' + values.join('、') + '，平均值是？', correct: fixed(sum / 3, 2), distractors: [fixed(sum, 2), fixed(sum / 2, 2), fixed(sum / 4, 2)], explanation: '对三次测量等权取平均。把三个读数相加，再除以 3。' };
      },
      (next) => {
        const truth = int(next, 20, 80), measured = truth + int(next, -5, 5) || truth + 1;
        return { prompt: '真实值 ' + truth + '，测量值 ' + measured + '，绝对误差是？', correct: String(Math.abs(measured - truth)), distractors: [String(Math.abs(measured - truth) + 1), String(Math.abs(measured - truth) + 2), String(truth)], explanation: '绝对误差取测量值与真实值差的绝对值。若二者相同，误差就是零。' };
      },
      (next) => {
        const values = [int(next, 5, 30), int(next, 5, 30), int(next, 5, 30)];
        return { prompt: '测量数据 ' + values.join('、') + ' 的极差是？', correct: String(Math.max(...values) - Math.min(...values)), distractors: [String(Math.max(...values) + Math.min(...values)), String(Math.max(...values)), String(Math.min(...values))], explanation: '极差用最大测量值减去最小测量值，表示测得读数的跨度。' };
      }
    ],
    binary: [
      (next) => {
        const length = int(next, 4, 6);
        let bits = '1';
        for (let index = 1; index < length; index++) bits += String(int(next, 0, 1));
        const decimal = parseInt(bits, 2), reversed = parseInt([...bits].reverse().join(''), 2);
        return { prompt: '二进制数 ' + bits + ' 对应的十进制数是？', correct: String(decimal), distractors: [String(decimal + 1), String(decimal - 1), String(reversed)], explanation: '从最右一位起，二进制各位的权值依次是 1、2、4、8 等。把每一位乘以对应权值，再把所有乘积加起来。' };
      },
      (next) => {
        const decimal = int(next, 8, 63);
        return { prompt: '十进制数 ' + decimal + ' 对应的二进制数是？', correct: decimal.toString(2), distractors: [(decimal + 1).toString(2), (decimal - 1).toString(2), (decimal * 2).toString(2)], explanation: '将十进制数反复除以 2，每步记录余数，直到商为零。按余数出现的逆序读出二进制。' };
      }
    ],
    complexity: [
      (next) => {
        const power = int(next, 3, 10), count = 2 ** power;
        return { prompt: '对 ' + count + ' 个有序元素做二分查找，最坏情况下大约需要比较多少次？', correct: String(power + 1), distractors: [String(power), String(power + 2), String(count / 2)], explanation: '按每轮比较一次且保留约一半元素来计数。对 2^k 个元素，最坏会缩小 k 次后再比较最后一个元素，共 k+1 次。' };
      },
      (next) => {
        const layers = int(next, 2, 6);
        return { prompt: '一棵层数为 ' + layers + ' 的满二叉树，最多有多少个结点？', correct: String(2 ** layers - 1), distractors: [String(2 ** (layers - 1) - 1), String(2 ** layers), String(2 ** (layers + 1) - 1)], explanation: '满二叉树从根开始各层结点数为 1、2、4 等。层数为 h 时把这 h 项相加，得到 2^h−1。' };
      },
      (next) => {
        const power = int(next, 3, 9), count = 2 ** power;
        return { prompt: '对 ' + count + ' 个元素做归并排序，递归分解的层数是？', correct: String(power), distractors: [String(power + 1), String(power - 1), String(count)], explanation: '归并排序每次把问题规模减半。对 2^k 个元素，减半 k 次后到达单元素，因此有 k 层分解。' };
      },
      (next) => {
        const buckets = choose(next, [10, 20, 25, 50]), count = buckets * int(next, 2, 5);
        return { prompt: '哈希表有 ' + buckets + ' 个桶，装入 ' + count + ' 个元素，装载因子是？', correct: String(count / buckets), distractors: [String(buckets / count), String(count - buckets), String(count * buckets)], explanation: '装载因子为表中元素数除以桶数。采用链地址法时，同一个桶可以含有多个元素，装载因子可大于 1。' };
      }
    ],
    stress: [
      (next) => {
        const force = int(next, 10, 60), area = choose(next, [100, 200, 250, 400, 500]);
        return { prompt: '轴向拉力 ' + force + ' kN 作用在截面积 ' + area + ' mm² 的杆件上，正应力是？', correct: fixed(force * 1000 / area, 2) + ' MPa', distractors: [fixed(force / area, 2) + ' MPa', fixed(force * area / 1000, 2) + ' MPa', fixed(force * 1000 / (area * 2), 2) + ' MPa'], explanation: '轴向正应力 σ=F/A。先把 kN 乘 1000 转成 N，再除以 mm² 为单位的截面积，1 N/mm²=1 MPa。' };
      },
      (next) => {
        const length = choose(next, [1, 2, 4, 5]), change = int(next, 1, 8);
        return { prompt: '杆件原长 ' + length + ' m，受拉后伸长 ' + change + ' mm，线应变是？', correct: fixed(change / (length * 1000), 5), distractors: [fixed(change / length, 5), fixed(change / (length * 100), 5), fixed(length / change, 5)], explanation: '线应变等于伸长量除以原长。先把原长换算为毫米，与伸长量统一单位后再相除。' };
      },
      (next) => {
        const force = int(next, 20, 100);
        return { prompt: '简支梁跨中受集中力 ' + force + ' kN，两端支座反力各为？', correct: fixed(force / 2, 1) + ' kN', distractors: [force + ' kN', fixed(force / 4, 1) + ' kN', fixed(force * 2, 1) + ' kN'], explanation: '跨中载荷左右对称，两支座反力相等。由竖直力平衡，两者之和等于集中力，所以各为集中力的一半。' };
      },
      (next) => {
        const force = int(next, 20, 100), span = 10, distance = int(next, 2, 8);
        return { prompt: '简支梁跨度 ' + span + ' m，集中力 ' + force + ' kN 距左端 ' + distance + ' m，左端支座反力是？', correct: fixed(force * (span - distance) / span, 2) + ' kN', distractors: [fixed(force * distance / span, 2) + ' kN', fixed(force / 2, 1) + ' kN', force + ' kN'], explanation: '以右支座为取矩点。左反力乘全跨长度等于集中力乘其到右支座的距离，故左反力为集中力乘 (跨度−距左端距离) 再除以跨度。' };
      },
      (next) => {
        const ultimate = choose(next, [300, 400, 500, 600]), allowable = choose(next, [100, 150, 200]);
        return { prompt: '材料极限应力 ' + ultimate + ' MPa，许用应力 ' + allowable + ' MPa，安全系数是？', correct: fixed(ultimate / allowable, 2), distractors: [fixed(allowable / ultimate, 2), String(ultimate - allowable), String(ultimate + allowable)], explanation: '安全系数按极限应力除以许用应力计算。二者单位相同，所得比值无量纲。' };
      }
    ],
    accounting: [
      (next) => {
        const liability = int(next, 20, 80), equity = int(next, 20, 80);
        return { prompt: '企业负债 ' + liability + ' 万元、所有者权益 ' + equity + ' 万元，资产总额是？', correct: liability + equity + ' 万元', distractors: [liability - equity + ' 万元', liability * equity + ' 万元', equity - liability + ' 万元'], explanation: '会计等式为资产=负债+所有者权益。把题给负债和所有者权益相加即可。' };
      },
      (next) => {
        const revenue = int(next, 50, 200), expense = int(next, 20, revenue - 1);
        return { prompt: '营业收入 ' + revenue + ' 万元、营业成本与费用合计 ' + expense + ' 万元，净利润是？', correct: revenue - expense + ' 万元', distractors: [revenue + expense + ' 万元', expense + ' 万元', fixed(revenue / expense, 2) + ' 万元'], explanation: '按题设简化利润口径，净利润等于收入减去已给的成本与费用合计。' };
      },
      (next) => {
        const revenue = int(next, 80, 200), cost = int(next, 20, revenue - 1);
        return { prompt: '销售收入 ' + revenue + ' 万元，销售成本 ' + cost + ' 万元，毛利是？', correct: revenue - cost + ' 万元', distractors: [revenue + cost + ' 万元', cost + ' 万元', fixed(revenue / cost, 2) + ' 万元'], explanation: '毛利只扣对应的销售成本。在题设中用销售收入减销售成本。' };
      },
      (next) => {
        const assets = choose(next, [100, 200, 300, 400]), liabilities = choose(next, [50, 100, 200]);
        return { prompt: '流动资产 ' + assets + ' 万元、流动负债 ' + liabilities + ' 万元，流动比率是？', correct: fixed(assets / liabilities, 2), distractors: [fixed(liabilities / assets, 2), String(assets - liabilities), String(assets + liabilities)], explanation: '流动比率衡量流动资产对流动负债的覆盖程度，用流动资产除以流动负债。' };
      }
    ],
    finance: [
      (next) => {
        const principal = choose(next, [1000, 2000, 5000]), rate = choose(next, [0.05, 0.1]), years = int(next, 1, 3);
        return { prompt: '本金 ' + principal + ' 元，年利率 ' + rate * 100 + '%，按复利计算 ' + years + ' 年后的本利和是？', correct: fixed(principal * (1 + rate) ** years, 2) + ' 元', distractors: [fixed(principal * (1 + rate * years), 2) + ' 元', fixed(principal * rate * years, 2) + ' 元', fixed(principal * (1 + rate * 2), 2) + ' 元'], explanation: '按复利每年将当时余额乘 (1+r)。经过 n 年，本利和为本金 P·(1+r)^n。' };
      },
      (next) => {
        const start = choose(next, [100, 200, 500]), percent = choose(next, [10, 20, 25]);
        return { prompt: '某资产从 ' + start + ' 元涨到 ' + fixed(start * (1 + percent / 100), 2) + ' 元，收益率是？', correct: percent + '%', distractors: [fixed(percent / 2, 1) + '%', percent * 2 + '%', fixed(100 / percent, 2) + '%'], explanation: '价格变动收益率等于 (期末价格−期初价格)/期初价格。先用价格差除以期初价格，再写成百分数。' };
      },
      (next) => {
        const first = int(next, 5, 15), second = int(next, 1, 10);
        return { prompt: '投资有 30% 概率收益 ' + first + '%、70% 概率收益 ' + second + '%，预期收益率是？', correct: fixed((30 * first + 70 * second) / 100, 2) + '%', distractors: [fixed((first + second) / 2, 2) + '%', fixed(first + second, 2) + '%', fixed((first - second) / 2, 2) + '%'], explanation: '把每个情形下的收益率乘以相应发生概率再相加。本题按 30% 与 70% 对两个收益率加权。' };
      },
      (next) => {
        const initial = choose(next, [100, 200, 400]), annual = choose(next, [20, 40, 50]);
        return { prompt: '项目初始投资 ' + initial + ' 万元，每年净现金流 ' + annual + ' 万元，静态投资回收期是？', correct: fixed(initial / annual, 2) + ' 年', distractors: [fixed(annual / initial, 2) + ' 年', initial + annual + ' 年', fixed(initial / (annual * 2), 2) + ' 年'], explanation: '每年净现金流相同且按静态口径不折现，回收期等于初始投资除以年净现金流。' };
      }
    ],
    economics: [
      (next) => {
        const price = choose(next, [10, 20, 25]), quantity = choose(next, [10, 20, 40, 50]);
        return { prompt: '价格上涨 ' + price + '% 使需求量下降 ' + quantity + '%，需求价格弹性（取绝对值）是？', correct: fixed(quantity / price, 2), distractors: [fixed(price / quantity, 2), fixed((quantity + price) / 100, 2), String(quantity - price)], explanation: '需求价格弹性绝对值等于需求量变动百分比的绝对值除以价格变动百分比的绝对值。' };
      },
      (next) => {
        const amount = choose(next, [100, 200, 500, 1000]), rate = choose(next, [6.5, 7, 7.2]);
        return { prompt: '按 1 外币 = ' + rate + ' 元人民币计算，' + amount + ' 外币可兑换多少元人民币？', correct: fixed(amount * rate, 2) + ' 元', distractors: [fixed(amount / rate, 2) + ' 元', fixed(amount + rate, 2) + ' 元', fixed(amount * rate / 10, 2) + ' 元'], explanation: '题给汇率表示一单位外币可兑换多少人民币。将外币金额乘以该汇率即可。' };
      },
      (next) => {
        const startQuantity = int(next, 10, 50), endQuantity = startQuantity + int(next, 5, 20);
        const startCost = startQuantity * int(next, 2, 6), endCost = startCost + int(next, 20, 80);
        return { prompt: '产量从 ' + startQuantity + ' 增加到 ' + endQuantity + ' 时，总成本从 ' + startCost + ' 增加到 ' + endCost + '，边际成本约为？', correct: fixed((endCost - startCost) / (endQuantity - startQuantity), 2), distractors: [fixed(endCost / endQuantity, 2), fixed((endCost - startCost) / (endQuantity + startQuantity), 2), fixed(endCost - startCost, 2)], explanation: '先求总成本增量与产量增量。边际成本在题目指定区间内用 Δ总成本/Δ产量近似。' };
      }
    ],
    operations: [
      (next) => {
        const minutes = choose(next, [240, 300, 360, 480]), perUnit = choose(next, [4, 5, 6, 8]);
        return { prompt: '一条产线可用 ' + minutes + ' 分钟，每件产品需要 ' + perUnit + ' 分钟，理论产能是？', correct: fixed(minutes / perUnit, 2) + ' 件', distractors: [minutes * perUnit + ' 件', fixed(minutes / perUnit / 2, 2) + ' 件', minutes + perUnit + ' 件'], explanation: '每件耗用的时间固定，理论产能为可用生产时间除以单位耗时。' };
      },
      (next) => {
        const capacity = choose(next, [100, 200, 250, 400]), actual = capacity * choose(next, [0.6, 0.75, 0.8, 0.9]);
        return { prompt: '设备理论产能 ' + capacity + ' 件，实际产出 ' + actual + ' 件，产能利用率是？', correct: fixed(actual / capacity * 100, 1) + '%', distractors: [fixed(capacity / actual * 100, 1) + '%', fixed((capacity - actual) / capacity * 100, 1) + '%', fixed(actual / capacity * 10, 1) + '%'], explanation: '产能利用率为实际产出除以理论产能，再写为百分数。' };
      },
      (next) => {
        const times = [int(next, 2, 6), int(next, 1, 5), int(next, 2, 6), int(next, 1, 4)];
        const total = times.reduce((sum, value) => sum + value, 0);
        return { prompt: '某项目四道工序的持续时间分别为 ' + times.join('、') + ' 天，若串行执行，总工期是？', correct: total + ' 天', distractors: [Math.max(...times) + ' 天', total + Math.min(...times) + ' 天', total * 2 + ' 天'], explanation: '串行任务依次开始，耗时没有重叠。将四道工序的天数直接相加。' };
      }
    ],
    project: [
      (next) => {
        const times = [int(next, 2, 6), int(next, 1, 5), int(next, 2, 6), int(next, 1, 4)];
        const total = times.reduce((sum, value) => sum + value, 0);
        return { prompt: '项目四道工序的持续时间分别为 ' + times.join('、') + ' 天，若串行执行，总工期是？', correct: total + ' 天', distractors: [Math.max(...times) + ' 天', total + Math.min(...times) + ' 天', total * 2 + ' 天'], explanation: '工序串行时后一项必须等前一项结束。总工期等于全部工序时长之和。' };
      },
      (next) => {
        const a = int(next, 2, 6), b = int(next, 2, 6), c = int(next, 2, 6), d = int(next, 2, 6);
        const first = a + b, second = c + d;
        return { prompt: '项目有两条并行路径：路径 A 需 ' + a + ' 天和 ' + b + ' 天，路径 B 需 ' + c + ' 天和 ' + d + ' 天。项目最短完工时间是？', correct: Math.max(first, second) + ' 天', distractors: [Math.min(first, second) + ' 天', first + second + ' 天', Math.abs(first - second) + ' 天'], explanation: '分别将同一条路径的工序时长相加。两条路径并行，但项目结束需两条均完成，因此取较长路径的总时长。' };
      },
      (next) => {
        const optimistic = int(next, 1, 6), likely = optimistic + int(next, 2, 4), pessimistic = likely + int(next, 2, 4);
        const expected = (optimistic + 4 * likely + pessimistic) / 6;
        return { prompt: '某工序乐观工期 ' + optimistic + ' 天、最可能工期 ' + likely + ' 天、悲观工期 ' + pessimistic + ' 天，PERT 预期工期是？', correct: fixed(expected, 2) + ' 天', distractors: [fixed((optimistic + likely + pessimistic) / 3, 2) + ' 天', pessimistic + ' 天', fixed((optimistic + pessimistic) / 2, 2) + ' 天'], explanation: '用 PERT 的三点估计：把乐观时长、4 倍最可能时长和悲观时长相加，再除以 6。' };
      }
    ],
    international: [
      (next) => {
        const amount = choose(next, [100, 200, 500, 1000]), rate = choose(next, [6.5, 7, 7.2]);
        return { prompt: '按 1 外币 = ' + rate + ' 元人民币计算，' + amount + ' 外币可兑换多少元人民币？', correct: fixed(amount * rate, 2) + ' 元', distractors: [fixed(amount / rate, 2) + ' 元', fixed(amount + rate, 2) + ' 元', fixed(amount * rate / 10, 2) + ' 元'], explanation: '题给汇率表示一单位外币可兑换的人民币数，外币金额乘汇率得到人民币金额。' };
      },
      (next) => {
        const amount = choose(next, [1400, 2100, 3500]), rate = choose(next, [6.5, 7, 7.5]);
        return { prompt: '按 1 外币 = ' + rate + ' 元人民币计算，' + amount + ' 元人民币可兑换多少外币？', correct: fixed(amount / rate, 2) + ' 外币', distractors: [fixed(amount * rate, 2) + ' 外币', fixed(amount - rate, 2) + ' 外币', fixed(amount / rate / 10, 2) + ' 外币'], explanation: '题给汇率表示一单位外币需要的人民币数，人民币金额除以汇率得到外币金额。' };
      },
      (next) => {
        const fob = choose(next, [100, 200, 300]), freight = choose(next, [10, 20, 30]), insurance = choose(next, [5, 10, 15]);
        return { prompt: '一批货物 FOB 价 ' + fob + ' 万元，运费 ' + freight + ' 万元，保险费 ' + insurance + ' 万元，CIF 价是？', correct: fob + freight + insurance + ' 万元', distractors: [fob + freight + ' 万元', fob + insurance + ' 万元', fob * 2 + ' 万元'], explanation: '按题目所用计价口径，CIF 等于 FOB 货值加运费及保险费。' };
      },
      (next) => {
        const price = choose(next, [100, 200, 400]), tariff = choose(next, [5, 10, 15]);
        return { prompt: '进口货物完税价格 ' + price + ' 万元，关税税率 ' + tariff + '%，应缴关税是？', correct: fixed(price * tariff / 100, 2) + ' 万元', distractors: [fixed(price * tariff / 1000, 2) + ' 万元', fixed(price + tariff, 2) + ' 万元', fixed(price / tariff, 2) + ' 万元'], explanation: '应缴从价关税为完税价格乘关税税率。代入前把百分数换成小数。' };
      }
    ],
    traffic: [
      (next) => {
        const density = int(next, 20, 80), speed = int(next, 20, 60);
        return { prompt: '某路段交通密度为 ' + density + ' 辆/km，平均速度为 ' + speed + ' km/h，交通流量约为？', correct: density * speed + ' 辆/h', distractors: [density + speed + ' 辆/h', fixed(speed / density, 2) + ' 辆/h', density * speed * 2 + ' 辆/h'], explanation: '交通流量 Q=交通密度 K×平均速度 V。辆/km 与 km/h 相乘后变为辆/h。' };
      },
      (next) => {
        const headway = int(next, 2, 6);
        return { prompt: '一条车道的最小车头时距为 ' + headway + ' 秒，理论通行能力约为？', correct: fixed(3600 / headway, 0) + ' 辆/h', distractors: [fixed(headway * 60, 0) + ' 辆/h', fixed(3600 / headway / 2, 0) + ' 辆/h', fixed(3600 * headway, 0) + ' 辆/h'], explanation: '每辆车按最小车头时距占用通过时间。将一小时的 3600 秒除以题给时距，按题意取整。' };
      },
      (next) => {
        const headway = int(next, 6, 12);
        return { prompt: '铁路区间追踪列车间隔为 ' + headway + ' 分钟，按 1440 分钟计算，通过能力约为？', correct: fixed(1440 / headway, 0) + ' 列/日', distractors: [fixed(headway * 60, 0) + ' 列/日', fixed(1440 / headway / 2, 0) + ' 列/日', fixed(1440 * headway, 0) + ' 列/日'], explanation: '按全天连续使用的简化口径，可用时间为 1440 分钟。用该时间除以列车追踪间隔，按题意取整。' };
      },
      (next) => {
        const arrival = int(next, 2, 8), service = arrival + int(next, 2, 6);
        return { prompt: 'M/M/1 排队系统到达率 ' + arrival + ' 人/h、服务率 ' + service + ' 人/h，服务台利用率是？', correct: fixed(arrival / service, 2), distractors: [fixed(service / arrival, 2), fixed(arrival * service, 2), fixed(1 - arrival / service, 2)], explanation: '在 M/M/1 模型中，服务器利用率为到达率 λ 除以服务率 μ，二者单位应一致。' };
      }
    ],
    soil: [
      (next) => {
        const total = int(next, 100, 300), pore = int(next, 20, 100);
        return { prompt: '某点总应力为 ' + total + ' kPa，孔隙水压力为 ' + pore + ' kPa，有效应力是？', correct: total - pore + ' kPa', distractors: [total + pore + ' kPa', pore + ' kPa', total + ' kPa'], explanation: '土体总应力由骨架承担的有效应力和孔隙水压力组成。用总应力减去孔隙水压力。' };
      },
      (next) => {
        const voidVolume = fixed(int(next, 2, 6) / 10, 1), solidVolume = fixed(int(next, 5, 8) / 10, 1);
        return { prompt: '土体孔隙体积为 ' + voidVolume + ' m³、固体颗粒体积为 ' + solidVolume + ' m³，孔隙比 e 是？', correct: fixed(Number(voidVolume) / Number(solidVolume), 2), distractors: [fixed(Number(solidVolume) / Number(voidVolume), 2), fixed(Number(voidVolume) + Number(solidVolume), 2), fixed(Number(voidVolume) * Number(solidVolume), 2)], explanation: '孔隙比 e 的分母是固体颗粒体积，分子是孔隙体积。用总体积作分母得到的是孔隙率。' };
      },
      (next) => {
        const waterVolume = fixed(int(next, 1, 5) / 10, 1), voidVolume = fixed(int(next, 5, 8) / 10, 1);
        return { prompt: '土体孔隙体积为 ' + voidVolume + ' m³、孔隙水体积为 ' + waterVolume + ' m³，饱和度约为？', correct: fixed(Number(waterVolume) / Number(voidVolume) * 100, 0) + '%', distractors: [fixed(Number(voidVolume) / Number(waterVolume) * 100, 0) + '%', fixed((Number(voidVolume) - Number(waterVolume)) * 100, 0) + '%', fixed(Number(waterVolume) * 100, 0) + '%'], explanation: '饱和度描述孔隙中被水填充的比例。用孔隙水体积除以总孔隙体积，再写成百分数。' };
      }
    ],
    machine: [
      (next) => {
        const first = int(next, 15, 30), second = first * int(next, 2, 4);
        return { prompt: '一对齿轮齿数分别为 ' + first + ' 和 ' + second + '，传动比 i 是？', correct: fixed(second / first, 2), distractors: [fixed(first / second, 2), String(first + second), String(second - first)], explanation: '按题目给出的顺序，把前者视为主动轮、后者为从动轮。以从动轮齿数除以主动轮齿数得到传动比。' };
      },
      (next) => {
        const input = choose(next, [500, 1000, 2000]), output = input * choose(next, [0.7, 0.8, 0.9]);
        return { prompt: '某机械输入功率 ' + input + ' W、输出功率 ' + output + ' W，机械效率是？', correct: fixed(output / input * 100, 0) + '%', distractors: [fixed(input / output * 100, 0) + '%', fixed((input - output) / input * 100, 0) + '%', fixed(output / input * 10, 0) + '%'], explanation: '机械效率为有用输出功率除以总输入功率，再将比值转成百分数。' };
      },
      (next) => {
        const power = int(next, 2, 10), speed = choose(next, [1000, 1500, 2000, 3000]);
        return { prompt: '电机功率 ' + power + ' kW、转速 ' + speed + ' r/min，按 T=9550P/n，输出转矩约为？', correct: fixed(9550 * power / speed, 2) + ' N·m', distractors: [fixed(speed / (9550 * power), 2) + ' N·m', fixed(9550 * speed / power, 2) + ' N·m', fixed(power * speed / 9550, 2) + ' N·m'], explanation: '用题给公式 T=9550P/n。功率使用 kW，转速使用 r/min，所得转矩为 N·m。' };
      },
      (next) => {
        const diameter = choose(next, [0.1, 0.2, 0.3, 0.5]), speed = choose(next, [500, 800, 1200]);
        return { prompt: '带轮直径 ' + diameter + ' m、转速 ' + speed + ' r/min，带速约为？', correct: fixed(Math.PI * diameter * speed / 60, 2) + ' m/s', distractors: [fixed(diameter * speed / 60, 2) + ' m/s', fixed(Math.PI * diameter * speed, 2) + ' m/s', fixed(Math.PI * diameter / speed, 2) + ' m/s'], explanation: '带轮每转一圈，轮缘前进 πd 米。转速 n 的单位为转/分，所以带速 v=πdn/60 m/s。' };
      }
    ],
    power: [
      (next) => {
        const current = int(next, 5, 20), factor = choose(next, [0.8, 0.9]);
        return { prompt: '三相对称负载线电压 380 V、线电流 ' + current + ' A、功率因数 ' + factor + '，有功功率约为？', correct: fixed(Math.sqrt(3) * 380 * current * factor / 1000, 2) + ' kW', distractors: [fixed(380 * current * factor / 1000, 2) + ' kW', fixed(Math.sqrt(3) * 380 * current / 1000, 2) + ' kW', fixed(3 * 380 * current * factor / 1000, 2) + ' kW'], explanation: '对称三相有功功率 P=√3·U线·I线·cosφ。以伏、安代入得到瓦，再除以 1000 转成 kW。' };
      },
      (next) => {
        const high = choose(next, [10000, 35000, 110000]), low = choose(next, [400, 10000]);
        return { prompt: '变压器一次侧电压 ' + high + ' V、二次侧电压 ' + low + ' V，变比约为？', correct: fixed(high / low, 2), distractors: [fixed(low / high, 2), fixed(high + low, 2), fixed(high * low, 2)], explanation: '以一次侧电压除以二次侧电压，得到题设定义下无量纲的变比。' };
      },
      (next) => {
        const frequency = choose(next, [50, 60]), poles = choose(next, [1, 2, 3]);
        return { prompt: '电源频率 ' + frequency + ' Hz、极对数为 ' + poles + ' 的同步电机，同步转速是？', correct: fixed(60 * frequency / poles, 0) + ' r/min', distractors: [fixed(60 * frequency * poles, 0) + ' r/min', fixed(frequency / poles, 0) + ' r/min', fixed(60 * poles / frequency, 0) + ' r/min'], explanation: '同步转速 n=60f/p，f 用 Hz，p 是极对数。代入后单位为 r/min。' };
      },
      (next) => {
        const current = int(next, 5, 20), resistance = choose(next, [0.1, 0.2, 0.5, 1]);
        return { prompt: '线路电流 ' + current + ' A、电阻 ' + resistance + ' Ω，线路有功损耗约为？', correct: fixed(current * current * resistance, 2) + ' W', distractors: [fixed(current * resistance, 2) + ' W', fixed(current * current / resistance, 2) + ' W', fixed(current * resistance * resistance, 2) + ' W'], explanation: '题设线路的电阻损耗遵循焦耳定律 P=I²R。先对电流平方，再乘线路电阻。' };
      }
    ],
    signals: [
      (next) => {
        const maximum = choose(next, [2, 4, 8, 10]);
        return { prompt: '某模拟信号最高频率为 ' + maximum + ' kHz，按奈奎斯特采样定理，最低采样频率是？', correct: 2 * maximum + ' kHz', distractors: [maximum + ' kHz', maximum / 2 + ' kHz', 4 * maximum + ' kHz'], explanation: '理想奈奎斯特采样关系要求采样率至少为最高信号频率的两倍，按题给 kHz 数值乘以 2。' };
      },
      (next) => {
        const bandwidth = choose(next, [1, 2, 3]), snr = choose(next, [1, 3, 7, 15]);
        return { prompt: '信道带宽 ' + bandwidth + ' kHz、信噪比为 ' + snr + '，按香农公式，信道容量约为？', correct: fixed(bandwidth * Math.log2(1 + snr), 2) + ' kb/s', distractors: [fixed(bandwidth * snr, 2) + ' kb/s', fixed(bandwidth * Math.log2(snr), 2) + ' kb/s', fixed(bandwidth * (1 + snr), 2) + ' kb/s'], explanation: '香农公式 C=B log₂(1+S/N)，信噪比用题给的线性比值。带宽用 kHz 时，容量单位为 kb/s。' };
      },
      (next) => {
        const frequency = choose(next, [100, 150, 300, 600]);
        return { prompt: '频率为 ' + frequency + ' MHz 的电磁波，在自由空间中的波长约为？', correct: fixed(300 / frequency, 2) + ' m', distractors: [fixed(frequency / 300, 2) + ' m', fixed(300 * frequency, 2) + ' m', fixed(300 / frequency / 10, 2) + ' m'], explanation: '用 λ=c/f。光速约为 3×10⁸ m/s，频率若用 MHz，可以直接用 300 除以频率数值，单位为 m。' };
      },
      (next) => {
        const frequency = choose(next, [50, 100, 200, 500]);
        return { prompt: '频率为 ' + frequency + ' Hz 的周期信号，其周期是？', correct: fixed(1000 / frequency, 2) + ' ms', distractors: [fixed(frequency / 1000, 2) + ' ms', fixed(1000 * frequency, 2) + ' ms', fixed(1 / frequency, 2) + ' ms'], explanation: '周期和频率互为倒数。用 1 除以频率得到秒，再乘 1000 转成毫秒。' };
      }
    ],
    ml: [
      (next) => {
        const correct = int(next, 50, 95), total = 100;
        return { prompt: '某分类器在 ' + total + ' 个样本中预测正确 ' + correct + ' 个，准确率是？', correct: correct + '%', distractors: [100 - correct + '%', fixed(correct / 2, 0) + '%', fixed(correct * 2, 0) + '%'], explanation: '准确率为预测正确的样本数除以总样本数。本题总数为 100，正确个数即对应的百分数。' };
      },
      (next) => {
        const tp = int(next, 20, 60), fp = int(next, 5, 30);
        return { prompt: '某二分类器 TP=' + tp + '、FP=' + fp + '，精确率约为？', correct: fixed(tp / (tp + fp) * 100, 2) + '%', distractors: [fixed(fp / (tp + fp) * 100, 2) + '%', fixed(tp / fp * 100, 2) + '%', fixed((tp + fp) / tp * 100, 2) + '%'], explanation: '精确率以预测为正的样本为分母。预测为正包括真阳性和假阳性，计算 TP/(TP+FP) 后转成百分数。' };
      },
      (next) => {
        const tp = int(next, 20, 60), fn = int(next, 5, 30);
        return { prompt: '某二分类器 TP=' + tp + '、FN=' + fn + '，召回率约为？', correct: fixed(tp / (tp + fn) * 100, 2) + '%', distractors: [fixed(fn / (tp + fn) * 100, 2) + '%', fixed(tp / fn * 100, 2) + '%', fixed((tp + fn) / tp * 100, 2) + '%'], explanation: '召回率以实际为正的样本为分母。实际为正包括真阳性和假阴性，计算 TP/(TP+FN) 后转成百分数。' };
      },
      (next) => {
        const input = choose(next, [16, 32, 64]), kernel = choose(next, [3, 5]), stride = choose(next, [1, 2]);
        const output = Math.floor((input - kernel) / stride) + 1;
        return { prompt: '输入尺寸 ' + input + '、卷积核 ' + kernel + '、步长 ' + stride + '、无填充，输出尺寸是？', correct: output + '', distractors: [String(input - kernel + 1), String(Math.floor(input / stride)), String(output + kernel)], explanation: '无填充时，最后一个卷积窗口的起点不得超过输入尺寸减核尺寸。将差值除以步长向下取整，再加上起点为零的窗口。' };
      },
      (next) => {
        const weight = fixed(int(next, 2, 9) / 10, 1), gradient = fixed(int(next, 1, 9) / 10, 1), rate = choose(next, [0.1, 0.01]);
        return { prompt: '权重 w=' + weight + '、梯度 g=' + gradient + '、学习率 η=' + rate + '，按 w←w-ηg 更新后 w 约为？', correct: fixed(Number(weight) - rate * Number(gradient), 2), distractors: [fixed(Number(weight) + rate * Number(gradient), 2), fixed(rate * Number(gradient), 2), fixed(Number(weight) * rate, 2)], explanation: '梯度下降将原权重减去学习率乘梯度，即 w新=w−ηg。先算乘积再做减法。' };
      }
    ]
  };

  function courseById(id) {
    return COURSES.find((course) => course.id === id) || null;
  }
  function coursesForTerm(term, backgroundId, major) {
    return COURSES.filter((course) => course.term === term
      && (course.background === 'common' || course.background === backgroundId)
      && (!course.major || !major || course.major === major));
  }
  // Fixed questions related to specific courses. Concept courses use their subject pool.
  const PRACTICE_TOPIC_QUESTIONS = {
    calculus: ['math-1', 'math-2', 'math-3', 'math-6', 'math-7', 'math-8', 'math-12', 'math-14'],
    linear: ['math-4', 'math-10'],
    probability: ['math-5', 'math-11', 'math-13'],
    numerical: ['math-9'],
    mechanics: ['physics-1', 'physics-2', 'physics-3', 'physics-6', 'physics-7', 'physics-12'],
    circuits: ['physics-4', 'physics-5', 'physics-11'],
    binary: ['cs-1', 'cs-9', 'cs-10', 'cs-11', 'cs-14'],
    complexity: ['cs-2', 'cs-3', 'cs-6', 'cs-8', 'cs-12', 'cs-14'],
    stress: ['civil-6', 'civil-9'],
    accounting: QUESTIONS.accounting.map(question => question.id),
    finance: QUESTIONS.finance.map(question => question.id),
    economics: ['economics-1', 'economics-3', 'economics-5', 'economics-9', 'economics-10', 'economics-11', 'economics-12'],
    operations: ['management-4', 'management-6', 'management-12', 'management-13'],
    project: ['management-1', 'management-9', 'management-10', 'management-11', 'software-3', 'software-11'],
    international: ['economics-1', 'economics-6'],
    traffic: QUESTIONS.transport.map(question => question.id),
    soil: ['civil-1', 'civil-2', 'civil-5', 'civil-7', 'civil-11'],
    machine: QUESTIONS.mechanical.map(question => question.id),
    power: QUESTIONS.electrical.map(question => question.id),
    signals: QUESTIONS.communication.map(question => question.id),
    ml: QUESTIONS.ai.map(question => question.id)
  };
  const PRACTICE_METHODS = {
    'calculus:0': 'math-1', 'calculus:1': 'math-2', 'calculus:2': 'math-3',
    'calculus:3': 'math-6', 'calculus:4': 'math-4', 'linear:2': 'math-4',
    'probability:0': 'math-5', 'numerical:2': 'statistics:2', 'measurement:0': 'probability:3',
    'measurement:1': 'numerical:0', 'measurement:2': 'statistics:2',
    'mechanics:0': 'physics-1', 'mechanics:1': 'physics-2', 'mechanics:2': 'physics-3', 'mechanics:3': 'physics-7',
    'circuits:0': 'physics-4', 'circuits:3': 'physics-5', 'binary:0': 'cs-1',
    'accounting:0': 'accounting-2', 'accounting:1': 'accounting-5',
    'operations:2': 'project:0', 'international:0': 'economics:1',
    'traffic:0': 'transport-1', 'traffic:1': 'transport-3', 'traffic:2': 'transport-3', 'traffic:3': 'transport-5',
    'soil:0': 'civil-1', 'soil:1': 'civil-2', 'machine:0': 'mechanical-1', 'machine:1': 'mechanical-2',
    'power:0': 'electrical-1', 'power:1': 'electrical-2', 'power:2': 'electrical-3',
    'signals:0': 'communication-1', 'signals:1': 'communication-2', 'signals:2': 'communication-3',
    'ml:1': 'ai-2', 'ml:2': 'ai-3'
  };
  function methodOf(item) {
    const id = item.templateId || item.id;
    return PRACTICE_METHODS[id] || id;
  }
  function generateLibraryStudy(courseIds, next, previousMethods) {
    const used = new Set(previousMethods);
    return courseIds.map(id => {
      const course = courseById(id);
      const bank = QUESTIONS[course.subject].map(question => ({ id: question.id, question }));
      const generators = (TOPICS[course.topic] || []).map((generator, index) => ({ id: course.topic + ':' + index, generator }));
      const relevant = PRACTICE_TOPIC_QUESTIONS[course.topic] || [];
      const preferred = generators.length ? [...generators, ...bank.filter(item => relevant.includes(item.id))] : bank;
      const fresh = pool => pool.filter(item => !used.has(methodOf(item)));
      const available = [fresh(preferred), fresh(bank), preferred].find(pool => pool.length);
      const item = choose(next, available);
      const methodId = methodOf(item);
      used.add(methodId);
      const raw = item.generator ? item.generator(next, course) : item.question;
      const question = item.generator ? makeChoice(raw.prompt, raw.correct, raw.distractors, next) : fromBank(raw, next);
      return { ...question, id: item.id, methodId, courseId: id, courseName: course.name, subject: course.subject, explanation: raw.explanation };
    });
  }
  function generatedQuestion(course, next, serial, usedTypes) {
    const topics = TOPICS[course.topic];
    if (!Array.isArray(topics) || !topics.length) return null;
    const available = topics
      .map((generator, index) => ({ generator, templateId: course.topic + ':' + index }))
      .filter(({ templateId }) => !usedTypes.has(templateId));
    if (!available.length) return null;
    const picked = choose(next, available);
    usedTypes.add(picked.templateId);
    const raw = picked.generator(next, course);
    const question = makeChoice(raw.prompt, raw.correct, raw.distractors, next);
    return { ...question, id: 'gen-' + course.id + '-' + serial, templateId: picked.templateId };
  }
  function bankQuestion(course, next, used) {
    const pool = (EXAM_QUESTIONS[course.subject] || []).filter((question) => !used.has(question.id));
    if (!pool.length) return null;
    const picked = choose(next, pool);
    used.add(picked.id);
    return { ...fromBank(picked, next), id: picked.id, subject: course.subject, courseId: course.id, courseName: course.name, points: 20 };
  }
  // 优先关联只补缺口。自然命中的题保留，各课程题数和学期随机数位置保持不变。
  function preferPracticedMethods(questions, practice, seed, randomApi) {
    if (!practice.length) return;
    const target = Math.min(2, Math.floor(practice.length / 3));
    const familiar = question => practice.some(item => item.courseId === question.courseId && item.methodId === methodOf(question));
    let remaining = target - questions.filter(familiar).length;
    if (remaining <= 0) return;
    let rng = randomApi.create(seed + ':guarantee-1');
    const next = () => {
      const draw = randomApi.draw(rng);
      rng = draw.rng;
      return draw.number;
    };
    const candidates = [];
    for (const item of practice) {
      const course = courseById(item.courseId);
      const add = (question, rank) => {
        if (!questions.some(q => q.courseId === course.id && !familiar(q))) return;
        if (practice.some(p => p.courseId === course.id && p.prompt === question.prompt)) return;
        candidates.push({
          question: { subject: course.subject, courseId: course.id, courseName: course.name, points: 20, ...question },
          priority: rank + next()
        });
      };
      const generators = TOPICS[course.topic] || [];
      for (const [index, generate] of generators.entries()) {
        const templateId = course.topic + ':' + index;
        if (methodOf({ templateId }) !== item.methodId) continue;
        for (let attempt = 0; attempt < 15; attempt++) {
          const raw = generate(next, course);
          if (practice.some(p => p.prompt === raw.prompt) || questions.some(q => q.prompt === raw.prompt)) continue;
          add({ ...makeChoice(raw.prompt, raw.correct, raw.distractors, next), templateId, id: 'linked-' + course.id + '-' + templateId }, 0);
          break;
        }
      }
      for (const bank of QUESTIONS[course.subject]) {
        if (methodOf(bank) !== item.methodId) continue;
        const examItem = EXAM_QUESTIONS[course.subject].some(q => q.id === bank.id);
        // 与平衡测试使用同一套洗牌顺序，重复题干由 add 排除。
        let question = fromBank(bank, next);
        for (let i = 0; i < 10 && question.prompt === item.prompt && question.answer === item.answer; i++) {
          question = fromBank(bank, next);
        }
        add({ ...question, id: bank.id }, examItem ? 1 : 2);
      }
    }
    candidates.sort((a, b) => a.priority - b.priority);
    for (const { question } of candidates) {
      if (!remaining) break;
      if (questions.some(q => q.id === question.id || q.prompt === question.prompt ||
          (question.templateId && q.templateId === question.templateId) ||
          (q.courseId === question.courseId && methodOf(q) === methodOf(question)))) continue;
      const slots = questions.map((q, i) => ({ q, i })).filter(({ q }) => q.courseId === question.courseId && !familiar(q));
      if (!slots.length) continue;
      questions[choose(next, slots).i] = question;
      remaining--;
    }
  }
  function generateExam(courseIds, seed, randomApi, practice = []) {
    const courses = courseIds.map(courseById).filter(Boolean);
    if (courses.length !== courseIds.length || !courses.length) throw new Error('试卷课程无效');
    let rng = randomApi.create(String(seed));
    const next = () => { const drawn = randomApi.draw(rng); rng = drawn.rng; return drawn.number; };
    const used = new Set();
    const usedTypes = new Set();
    const questions = [];
    let serial = 0;
    const add = (course) => {
      const generated = generatedQuestion(course, next, ++serial, usedTypes);
      if (generated) {
        questions.push({ ...generated, subject: course.subject, courseId: course.id, courseName: course.name, points: 20 });
        return true;
      }
      const banked = bankQuestion(course, next, used);
      if (!banked) return false;
      questions.push(banked);
      return true;
    };
    for (const course of courses) {
      if (!add(course)) throw new Error('课程题库不足，无法生成试卷');
    }
    while (questions.length < 5) {
      if (!add(choose(next, courses))) {
        const fallback = Object.entries(EXAM_QUESTIONS).flatMap(([subject, list]) => list.filter((question) => !used.has(question.id)).map((question) => ({ subject, question })));
        if (!fallback.length) break;
        const picked = choose(next, fallback);
        used.add(picked.question.id);
        const base = fromBank(picked.question, next);
        questions.push({ ...base, id: picked.question.id, subject: picked.subject, courseId: courses[0].id, courseName: courses[0].name, points: 20 });
      }
    }
    for (let index = questions.length - 1; index > 0; index--) {
      const swap = Math.min(index, Math.floor(next() * (index + 1)));
      [questions[index], questions[swap]] = [questions[swap], questions[index]];
    }
    if (questions.length !== 5) throw new Error('题库不足，无法生成 5 道题');
    preferPracticedMethods(questions, practice, seed, randomApi);
    return { generator: 'v2', questions, answers: [], score: null, submitted: false };
  }
  function ratingFor(grade) {
    if (grade >= 90) return '优秀';
    if (grade >= 80) return '良好';
    if (grade >= 70) return '中等';
    if (grade >= 60) return '及格';
    return '不及格';
  }
  function gradeFor(usualScore, examScore) {
    return Math.round(usualScore * 0.4 + examScore * 0.6);
  }
  const api = { SUBJECTS, COURSES, QUESTIONS, LEGACY_QUESTIONS, TOPICS, courseById, coursesForTerm, generateExam, generateLibraryStudy, ratingFor, gradeFor };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CampusCourses = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
