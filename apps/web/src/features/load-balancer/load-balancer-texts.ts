import type { Locale } from "@/i18n";
import type { PropId, SwitchMode, WaveId } from "./load-balancer-data";

export const LOAD_BALANCER_TEXTS = {
  vi: {
    pageTitle: "Điều độ ga tàu HTTP",
    heading: "Điều độ ga tàu HTTP",
    subtitle: "Bạn chạm thiết bị 3D hoặc bấm phím 1 đến 4 để giữ ga chạy mượt.",
    sceneLabel: "Sân điều độ Load Balancer 3D tương tác",
    fallbackNotice: "Đang hiển thị bảng điều độ 2D tương tác do thiết bị không bật WebGL.",
    fallbackLabel: "Bảng điều độ 2D",
    start: "Bắt đầu ca trực",
    pause: "Tạm dừng",
    resume: "Tiếp tục",
    replay: "Chơi lại",
    backToDashboard: "Về Tổng quan",
    waveBadge: "Đợt {current}/{total}",
    timerLabel: "{left}s",
    healthLabel: "Độ ổn định",
    throughputLabel: "Thông lượng",
    latencyLabel: "Độ trễ",
    errorsLabel: "Lỗi 503",
    blockedLabel: "Chặn 429",
    cacheHitLabel: "Trúng đệm",
    rpsUnit: "req/s",
    msUnit: "ms",
    on: "BẬT",
    off: "TẮT",
    switchA: "Chỉ A",
    switchRR: "Chia A/B",
    switchB: "Chỉ B",
    propSwitch: "Cần gạt chia tải",
    propCache: "Đệm Redis",
    propIndex: "Chỉ mục DB",
    propRateLimit: "Cổng chặn lũ",
    tipSwitch: "Gạt sang Chia A/B để san tải đều hai máy chủ.",
    tipCache: "Bật đệm để trả ngay các yêu cầu đọc lặp lại.",
    tipIndex: "Xoay vòng chỉ mục để giảm tải truy vấn nặng.",
    tipRateLimit: "Hạ thanh chắn để chặn luồng bot trước khi vào ga.",
    serverA: "Máy chủ A",
    serverB: "Máy chủ B",
    entry: "Cổng vào",
    exit: "Cổng ra",
    dbVault: "PostgreSQL",
    overloaded: "Quá tải",
    waveTitleRoundRobin: "Đợt 1: Tăng lưu lượng vào Máy chủ A",
    waveBriefRoundRobin: "Lưu lượng dồn hết về nhánh A và bốc khói 503. Chạm cần gạt chia tải sang Chia A/B.",
    waveTitleCache: "Đợt 2: Yêu cầu đọc lặp lại dồn dập",
    waveBriefCache: "Lượng đọc trùng lặp vượt ngưỡng hai máy chủ. Bật trạm Đệm Redis để phản hồi nhanh.",
    waveTitleIndex: "Đợt 3: Truy vấn SQL nặng kéo chậm kho dữ liệu",
    waveBriefIndex: "Độ trễ tăng vọt vì quét toàn bảng. Bật vòng Chỉ mục DB quanh kho PostgreSQL.",
    waveTitleRateLimit: "Đợt 4: Đợt bùng nổ bot tấn công cổng vào",
    waveBriefRateLimit: "Gói màu đỏ tràn vào ga gây nghẽn toàn tuyến. Hạ Cổng chặn lũ để lọc 429.",
    statusReady: "Sẵn sàng. Nhấn Bắt đầu ca trực hoặc phím Space.",
    statusPaused: "Đã tạm dừng. Nhấn Tiếp tục hoặc phím Space.",
    statusWon: "Ca trực hoàn tất. Bạn giữ tuyến ổn định qua cả 4 đợt.",
    statusFailed: "Tuyến đã sập vì lỗi 503 hoặc độ trễ quá cao.",
    resultWinTitle: "Điều phối thành công",
    resultFailTitle: "Ga bị nghẽn tải",
    resultMissesLabel: "Điểm lỡ",
    resultServedLabel: "Tổng xử lý",
    resultCacheLabel: "Trả từ đệm",
    resultBlockedLabel: "Bot đã chặn",
    resultWaveHeader: "Chi tiết từng đợt",
    resultSummaryAllGood: "Bạn giữ ga chạy mượt qua cả {passed}/{total} đợt và không bỏ lỡ yêu cầu nào.",
    resultSummaryWonWithMisses: "Bạn vượt mượt {passed}/{total} đợt, còn {missed} đợt bị nghẽn tải. Xem chi tiết bên dưới để biết sai ở đâu và vì sao.",
    resultSummaryFailed: "Bạn giữ mượt {passed}/{total} đợt trước khi ca trực dừng ở {wave}. Xem lý do bên dưới để điều chỉnh ở lượt sau.",
    resultWavePassed: "Đúng, qua mượt",
    resultWaveMissed: "Bị nghẽn ({count} lượt lỡ)",
    resultWaveStopped: "Ga dừng tại đợt này",
    resultWaveUnreached: "Chưa tới đợt này",
    resultWhyRoundRobin: "Vì toàn bộ yêu cầu dồn vào một máy chủ vượt quá sức chứa nên phát sinh lỗi 503. Bạn cần gạt cần chia tải sang Chia A/B để san đều cho cả hai máy chủ.",
    resultWhyCache: "Vì yêu cầu đọc lặp lại quá nhiều làm nghẽn cả hai máy chủ. Bạn cần bật Đệm Redis để trả ngay các yêu cầu đọc trùng.",
    resultWhyIndex: "Vì truy vấn SQL nặng phải quét toàn bảng khiến kho PostgreSQL chậm và kéo nghẽn ngược lại máy chủ. Bạn cần bật Chỉ mục DB để rút ngắn độ trễ.",
    resultWhyRateLimit: "Vì luồng bot tràn vào cổng chiếm hết đường của yêu cầu thật. Bạn cần hạ Cổng chặn lũ để chặn bot bằng mã 429 ngay từ đầu tuyến.",
  },
  en: {
    pageTitle: "HTTP Railway Dispatch",
    heading: "HTTP Railway Dispatch",
    subtitle: "Click the 3D yard props or press keys 1 to 4 to keep traffic smooth.",
    sceneLabel: "Interactive 3D Load Balancer dispatch yard",
    fallbackNotice: "Showing the interactive 2D dispatch board because WebGL is unavailable on this device.",
    fallbackLabel: "2D dispatch board",
    start: "Start shift",
    pause: "Pause",
    resume: "Resume",
    replay: "Play again",
    backToDashboard: "Back to Dashboard",
    waveBadge: "Wave {current}/{total}",
    timerLabel: "{left}s",
    healthLabel: "Stability",
    throughputLabel: "Throughput",
    latencyLabel: "Latency",
    errorsLabel: "503 errors",
    blockedLabel: "429 blocked",
    cacheHitLabel: "Cache hits",
    rpsUnit: "req/s",
    msUnit: "ms",
    on: "ON",
    off: "OFF",
    switchA: "A only",
    switchRR: "Split A/B",
    switchB: "B only",
    propSwitch: "Track switch",
    propCache: "Redis cache",
    propIndex: "DB index ring",
    propRateLimit: "Rate-limit gate",
    tipSwitch: "Switch to Split A/B to balance both servers.",
    tipCache: "Turn on cache to serve repeated reads right away.",
    tipIndex: "Spin up the index ring to speed up heavy queries.",
    tipRateLimit: "Lower the crossing gate to block flood bots at entry.",
    serverA: "Server A",
    serverB: "Server B",
    entry: "Entry",
    exit: "Exit",
    dbVault: "PostgreSQL",
    overloaded: "Overloaded",
    waveTitleRoundRobin: "Wave 1: Rising load on Server A",
    waveBriefRoundRobin: "All traffic hits branch A and triggers 503 smoke. Click the track switch to Split A/B.",
    waveTitleCache: "Wave 2: Heavy repeated reads",
    waveBriefCache: "Duplicate read requests swamp both servers. Enable the Redis cache pad for fast hits.",
    waveTitleIndex: "Wave 3: Slow SQL queries stall the vault",
    waveBriefIndex: "Latency spikes under full-table scans. Turn on the DB index ring around PostgreSQL.",
    waveTitleRateLimit: "Wave 4: Bot flood surges the entry rail",
    waveBriefRateLimit: "Coral flood packets rush past entry. Lower the rate-limit gate to drop them as 429.",
    statusReady: "Ready. Click Start shift or press Space.",
    statusPaused: "Paused. Click Resume or press Space.",
    statusWon: "Shift complete. You kept the yard steady across all 4 waves.",
    statusFailed: "Yard halted due to sustained 503 errors or extreme latency.",
    resultWinTitle: "Dispatch cleared",
    resultFailTitle: "Yard overloaded",
    resultMissesLabel: "Misses",
    resultServedLabel: "Total served",
    resultCacheLabel: "Cache hits",
    resultBlockedLabel: "Bots blocked",
    resultWaveHeader: "Wave breakdown",
    resultSummaryAllGood: "You kept the yard smooth across all {passed}/{total} waves with zero missed requests.",
    resultSummaryWonWithMisses: "You cleared {passed}/{total} waves cleanly, while {missed} had congestion. Check below for where it happened and why.",
    resultSummaryFailed: "You kept {passed}/{total} waves smooth before the shift stopped at {wave}. Review the cause below for your next run.",
    resultWavePassed: "Passed smoothly",
    resultWaveMissed: "Congested ({count} misses)",
    resultWaveStopped: "Yard stopped here",
    resultWaveUnreached: "Not reached yet",
    resultWhyRoundRobin: "All traffic hit one server past capacity and caused 503 errors. Switch the track lever to Split A/B to balance both servers.",
    resultWhyCache: "Repeated read requests overwhelmed both servers. Turn on the Redis cache to serve duplicate reads immediately.",
    resultWhyIndex: "Heavy SQL queries triggered full-table scans that slowed PostgreSQL and backed up the servers. Enable the DB index ring to cut latency.",
    resultWhyRateLimit: "A bot flood filled the entry rail and starved real requests. Lower the rate-limit gate to block bots with 429 at the entrance.",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type LoadBalancerTextKey = keyof typeof LOAD_BALANCER_TEXTS.vi;

export function loadBalancerText(
  locale: Locale,
  key: LoadBalancerTextKey,
  params: Record<string, string | number> = {},
): string {
  const raw = LOAD_BALANCER_TEXTS[locale][key];
  return raw.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

export function waveTitleKey(id: WaveId): LoadBalancerTextKey {
  switch (id) {
    case "round-robin-split":
      return "waveTitleRoundRobin";
    case "redis-cache-shield":
      return "waveTitleCache";
    case "db-index-boost":
      return "waveTitleIndex";
    case "rate-limit-guard":
      return "waveTitleRateLimit";
  }
}

export function waveBriefKey(id: WaveId): LoadBalancerTextKey {
  switch (id) {
    case "round-robin-split":
      return "waveBriefRoundRobin";
    case "redis-cache-shield":
      return "waveBriefCache";
    case "db-index-boost":
      return "waveBriefIndex";
    case "rate-limit-guard":
      return "waveBriefRateLimit";
  }
}

export function propLabelKey(id: PropId): LoadBalancerTextKey {
  switch (id) {
    case "switch":
      return "propSwitch";
    case "cache":
      return "propCache";
    case "index":
      return "propIndex";
    case "ratelimit":
      return "propRateLimit";
  }
}

export function propTipKey(id: PropId): LoadBalancerTextKey {
  switch (id) {
    case "switch":
      return "tipSwitch";
    case "cache":
      return "tipCache";
    case "index":
      return "tipIndex";
    case "ratelimit":
      return "tipRateLimit";
  }
}

export function switchModeLabelKey(mode: SwitchMode): LoadBalancerTextKey {
  switch (mode) {
    case "server-a":
      return "switchA";
    case "round-robin":
      return "switchRR";
    case "server-b":
      return "switchB";
  }
}

export function waveWhyKey(id: WaveId): LoadBalancerTextKey {
  switch (id) {
    case "round-robin-split":
      return "resultWhyRoundRobin";
    case "redis-cache-shield":
      return "resultWhyCache";
    case "db-index-boost":
      return "resultWhyIndex";
    case "rate-limit-guard":
      return "resultWhyRateLimit";
  }
}
