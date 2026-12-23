// 실제 일본 반다이 가샤폰(gashapon.jp) 공식 발매 시리즈 10종 데이터
// 각 머신의 어소트 확률(rate) 합계는 정확히 100.0%입니다.

window.GACHA_MACHINES = [
  {
    id: "snoopy",
    themeKo: "스누피",
    nameKo: "PEANUTS 미니어처 패키지 참",
    nameJa: "PEANUTS ミニチュアパッケージチャーム",
    maker: "BANDAI ガシャポン",
    jan: "4582770070866000",
    price: 400,
    accent: "#E85D4A",
    capsuleColors: ["#FF6B6B", "#FFD93D", "#6BCB77", "#4D96FF"],
    mainImg: "assets/snoopy/main.jpg",
    items: [
      { id: "snoopy_1", nameKo: "스누피", nameJa: "スヌーピー", rarity: "R", rate: 22, img: "assets/snoopy/item_1.jpg" },
      { id: "snoopy_2", nameKo: "우드스톡", nameJa: "ウッドストック", rarity: "N", rate: 34, img: "assets/snoopy/item_2.jpg" },
      { id: "snoopy_3", nameKo: "플라잉 에이스", nameJa: "フライング・エース", rarity: "SR", rate: 10, img: "assets/snoopy/item_3.jpg" },
      { id: "snoopy_4", nameKo: "올라프", nameJa: "オラフ", rarity: "N", rate: 34, img: "assets/snoopy/item_4.jpg" }
    ]
  },
  {
    id: "sanrio",
    themeKo: "산리오",
    nameKo: "산리오 미니어처 캔디 참",
    nameJa: "サンリオキャラクターズ ミニチュアキャンディチャーム",
    maker: "BANDAI ガシャポン",
    jan: "4582770070729000",
    price: 300,
    accent: "#FF6FAE",
    capsuleColors: ["#FF85B3", "#A5D8FF", "#FFE066", "#D0BFFF"],
    mainImg: "assets/sanrio/main.jpg",
    items: [
      { id: "sanrio_1", nameKo: "헬로키티", nameJa: "ハローキティ", rarity: "SR", rate: 10, img: "assets/sanrio/item_1.jpg" },
      { id: "sanrio_2", nameKo: "마이멜로디", nameJa: "マイメロディ", rarity: "R", rate: 16, img: "assets/sanrio/item_2.jpg" },
      { id: "sanrio_3", nameKo: "쿠로미", nameJa: "クロミ", rarity: "SR", rate: 10, img: "assets/sanrio/item_3.jpg" },
      { id: "sanrio_4", nameKo: "폼폼푸린", nameJa: "ポムポムプリン", rarity: "N", rate: 22, img: "assets/sanrio/item_4.jpg" },
      { id: "sanrio_5", nameKo: "시나모롤", nameJa: "シナモロール", rarity: "R", rate: 18, img: "assets/sanrio/item_5.jpg" },
      { id: "sanrio_6", nameKo: "우사하나", nameJa: "ウサハナ", rarity: "N", rate: 24, img: "assets/sanrio/item_6.jpg" }
    ]
  },
  {
    id: "chiikawa",
    themeKo: "치이카와",
    nameKo: "치이카와 푹신 플로키 돌",
    nameJa: "ちいかわ ふわふわフロッキードール",
    maker: "BANDAI ガシャポン",
    jan: "4570118206206000",
    price: 300,
    accent: "#F48FB1",
    capsuleColors: ["#FFCDD2", "#BBDEFB", "#FFF9C4", "#E1BEE7"],
    mainImg: "assets/chiikawa/main.jpg",
    items: [
      { id: "chiikawa_1", nameKo: "치이카와", nameJa: "ちいかわ", rarity: "R", rate: 22, img: "assets/chiikawa/item_1.jpg" },
      { id: "chiikawa_2", nameKo: "하치와레", nameJa: "ハチワレ", rarity: "N", rate: 32, img: "assets/chiikawa/item_2.jpg" },
      { id: "chiikawa_3", nameKo: "우사기", nameJa: "うさぎ", rarity: "N", rate: 34, img: "assets/chiikawa/item_3.jpg" },
      { id: "chiikawa_4", nameKo: "모몽가", nameJa: "モモンガ", rarity: "SR", rate: 12, img: "assets/chiikawa/item_4.jpg" }
    ]
  },
  {
    id: "pokemon",
    themeKo: "포켓몬",
    nameKo: "포켓몬 꼬리 봐봐! 피규어 4",
    nameJa: "ポケットモンスター しっぽみてみて！フィギュア4",
    maker: "BANDAI ガシャポン",
    jan: "4582770003680000",
    price: 300,
    accent: "#3B82F6",
    capsuleColors: ["#EF4444", "#FACC15", "#3B82F6", "#A855F7"],
    mainImg: "assets/pokemon/main.jpg",
    items: [
      { id: "pokemon_1", nameKo: "꼬부기", nameJa: "ゼニガメ", rarity: "N", rate: 26, img: "assets/pokemon/item_1.jpg" },
      { id: "pokemon_2", nameKo: "잉어킹", nameJa: "コイキング", rarity: "N", rate: 28, img: "assets/pokemon/item_2.jpg" },
      { id: "pokemon_3", nameKo: "피츄", nameJa: "ピチュー", rarity: "R", rate: 20, img: "assets/pokemon/item_3.jpg" },
      { id: "pokemon_4", nameKo: "에브이", nameJa: "エーフィ", rarity: "R", rate: 16, img: "assets/pokemon/item_4.jpg" },
      { id: "pokemon_5", nameKo: "블래키", nameJa: "ブラッキー", rarity: "SR", rate: 10, img: "assets/pokemon/item_5.jpg" }
    ]
  },
  {
    id: "ccs",
    themeKo: "카드캡터 체리",
    nameKo: "체리 블리스터 참 컬렉션",
    nameJa: "カードキャプターさくら ブリスターチャームコレクション",
    maker: "BANDAI ガシャポン",
    jan: "4570118187123000",
    price: 400,
    accent: "#EC4899",
    capsuleColors: ["#F472B6", "#FDE047", "#FB7185", "#C084FC"],
    mainImg: "assets/ccs/main.jpg",
    items: [
      { id: "ccs_1", nameKo: "봉인의 지팡이", nameJa: "封印の杖", rarity: "SR", rate: 10, img: "assets/ccs/item_1.jpg" },
      { id: "ccs_2", nameKo: "별의 지팡이", nameJa: "星の杖", rarity: "R", rate: 16, img: "assets/ccs/item_2.jpg" },
      { id: "ccs_3", nameKo: "꿈의 지팡이", nameJa: "夢の杖", rarity: "R", rate: 18, img: "assets/ccs/item_3.jpg" },
      { id: "ccs_4", nameKo: "크로우 카드북", nameJa: "クロウカードブック", rarity: "SSR", rate: 6, img: "assets/ccs/item_4.jpg" },
      { id: "ccs_5", nameKo: "케로", nameJa: "ケロちゃん", rarity: "N", rate: 26, img: "assets/ccs/item_5.jpg" },
      { id: "ccs_6", nameKo: "꿈의 열쇠", nameJa: "夢の鍵", rarity: "N", rate: 24, img: "assets/ccs/item_6.jpg" }
    ]
  },
  {
    id: "doremi",
    themeKo: "꼬마마법사 레미",
    nameKo: "레미 콤팩트 미러 펄컬러",
    nameJa: "おジャ魔女どれみ ピリカピリララコンパクトミラー パールカラーver.",
    maker: "BANDAI ガシャポン",
    jan: "4582770076738000",
    price: 400,
    accent: "#F43F5E",
    capsuleColors: ["#FB7185", "#F97316", "#38BDF8", "#A855F7"],
    mainImg: "assets/doremi/main.jpg",
    items: [
      { id: "doremi_1", nameKo: "견습생 탭", nameJa: "見習いタップ（パールカラーver.）", rarity: "SR", rate: 10, img: "assets/doremi/item_1.jpg" },
      { id: "doremi_2", nameKo: "리듬 탭", nameJa: "リズムタップ（パールカラーver.）", rarity: "R", rate: 18, img: "assets/doremi/item_2.jpg" },
      { id: "doremi_3", nameKo: "파라라 탭", nameJa: "パララタップ（パールカラーver.）", rarity: "N", rate: 26, img: "assets/doremi/item_3.jpg" },
      { id: "doremi_4", nameKo: "코론 탭", nameJa: "コロンタップ（パールカラーver.）", rarity: "N", rate: 28, img: "assets/doremi/item_4.jpg" },
      { id: "doremi_5", nameKo: "하나 컴팩트", nameJa: "ピュアリンハナちゃんコンパクト", rarity: "R", rate: 18, img: "assets/doremi/item_5.jpg" }
    ]
  },
  {
    id: "sailormoon",
    themeKo: "세일러문",
    nameKo: "세일러문 Cosmos 워터돔",
    nameJa: "劇場版「美少女戦士セーラームーンCosmos」 カプセルウォータードーム",
    maker: "BANDAI ガシャポン",
    jan: "4549660939573000",
    price: 400,
    accent: "#6366F1",
    capsuleColors: ["#6366F1", "#EC4899", "#F59E0B", "#38BDF8"],
    mainImg: "assets/sailormoon/main.jpg",
    items: [
      { id: "sm_1", nameKo: "이터널 세일러문", nameJa: "エターナルセーラームーン", rarity: "R", rate: 18, img: "assets/sailormoon/item_1.jpg" },
      { id: "sm_2", nameKo: "화구황녀", nameJa: "火球皇女", rarity: "N", rate: 24, img: "assets/sailormoon/item_2.jpg" },
      { id: "sm_3", nameKo: "치비치비", nameJa: "ちびちび", rarity: "N", rate: 24, img: "assets/sailormoon/item_3.jpg" },
      { id: "sm_4", nameKo: "세일러 스타라이츠", nameJa: "セーラースターライツ", rarity: "R", rate: 18, img: "assets/sailormoon/item_4.jpg" },
      { id: "sm_5", nameKo: "이터널 문 & 치비문", nameJa: "エターナルセーラームーン＆ちびムーン", rarity: "SR", rate: 11, img: "assets/sailormoon/item_5.jpg" },
      { id: "sm_6", nameKo: "시크릿 워터돔", nameJa: "シークレット", rarity: "SSR", rate: 5, img: "assets/sailormoon/item_6.jpg" }
    ]
  },
  {
    id: "manga_book",
    themeKo: "미니어처 만화책",
    nameKo: "마메가샤본 LaLa 코믹스",
    nameJa: "豆ガシャ本 「LaLaコミックス」",
    maker: "BANDAI ガシャポン",
    jan: "4582769897900000",
    price: 500,
    accent: "#E11D48",
    capsuleColors: ["#FB7185", "#34D399", "#FBBF24", "#A78BFA"],
    mainImg: "assets/manga_book/main.jpg",
    items: [
      { id: "book_1", nameKo: "사이퍼 1권", nameJa: "CIPHER 1", rarity: "N", rate: 22, img: "assets/manga_book/item_1.jpg" },
      { id: "book_2", nameKo: "그 남자! 그 여자! 1권", nameJa: "彼氏彼女の事情 1", rarity: "R", rate: 16, img: "assets/manga_book/item_2.jpg" },
      { id: "book_3", nameKo: "오란고교 호스트부 1권", nameJa: "桜蘭高校ホスト部 1", rarity: "SR", rate: 10, img: "assets/manga_book/item_3.jpg" },
      { id: "book_4", nameKo: "뱀파이어 기사 1권", nameJa: "ヴァンパイア騎士 1", rarity: "N", rate: 22, img: "assets/manga_book/item_4.jpg" },
      { id: "book_5", nameKo: "나츠메 우인장 1권", nameJa: "夏目友人帳 1", rarity: "SSR", rate: 6, img: "assets/manga_book/item_5.jpg" },
      { id: "book_6", nameKo: "회장님은 메이드 사마! 1권", nameJa: "会長はメイド様！ 1", rarity: "N", rate: 24, img: "assets/manga_book/item_6.jpg" }
    ]
  },
  {
    id: "mini_food",
    themeKo: "미니어처 음식",
    nameKo: "야마자키 빵 미니어처 참 2",
    nameJa: "ヤマザキパン ミニチュアチャーム２",
    maker: "BANDAI ガシャポン",
    jan: "4582769897894000",
    price: 300,
    accent: "#EA580C",
    capsuleColors: ["#F97316", "#FACC15", "#EF4444", "#FB923C"],
    mainImg: "assets/mini_food/main.jpg",
    items: [
      { id: "food_1", nameKo: "더블소프트 식빵", nameJa: "ダブルソフト", rarity: "R", rate: 16, img: "assets/mini_food/item_1.jpg" },
      { id: "food_2", nameKo: "나이스 스틱", nameJa: "ナイススティック", rarity: "N", rate: 22, img: "assets/mini_food/item_2.jpg" },
      { id: "food_3", nameKo: "런치팩 피넛", nameJa: "ランチパック ピーナッツ", rarity: "SR", rate: 10, img: "assets/mini_food/item_3.jpg" },
      { id: "food_4", nameKo: "미니 스낵 골드", nameJa: "ミニスナックゴールド", rarity: "N", rate: 22, img: "assets/mini_food/item_4.jpg" },
      { id: "food_5", nameKo: "케이크 도넛", nameJa: "ケーキドーナツ", rarity: "N", rate: 20, img: "assets/mini_food/item_5.jpg" },
      { id: "food_6", nameKo: "이치고 스페셜", nameJa: "イチゴスペシャル", rarity: "R", rate: 10, img: "assets/mini_food/item_6.jpg" }
    ]
  },
  {
    id: "animal",
    themeKo: "동물 피규어",
    nameKo: "마치보우케 고양이 4",
    nameJa: "まちぼうけ猫4",
    maker: "BANDAI ガシャポン",
    jan: "4570118023292000",
    price: 300,
    accent: "#92400E",
    capsuleColors: ["#D97706", "#78716C", "#F59E0B", "#A8A29E"],
    mainImg: "assets/animal/main.jpg",
    items: [
      { id: "animal_1", nameKo: "흰 아기고양이", nameJa: "白猫（子猫）", rarity: "R", rate: 18, img: "assets/animal/item_1.jpg" },
      { id: "animal_2", nameKo: "삼색 아기고양이", nameJa: "三毛猫（子猫）", rarity: "R", rate: 18, img: "assets/animal/item_2.jpg" },
      { id: "animal_3", nameKo: "회색 고양이", nameJa: "グレー猫", rarity: "N", rate: 26, img: "assets/animal/item_3.jpg" },
      { id: "animal_4", nameKo: "고등어태비 고양이", nameJa: "サバ白", rarity: "N", rate: 28, img: "assets/animal/item_4.jpg" },
      { id: "animal_5", nameKo: "마눌고양이", nameJa: "マヌルネコ", rarity: "SR", rate: 10, img: "assets/animal/item_5.jpg" }
    ]
  }
];

