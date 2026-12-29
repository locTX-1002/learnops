import type { Locale } from "@/i18n";
import type { PropId, SwitchMode, WaveId } from "./load-balancer-data";

export const LOAD_BALANCER_TEXTS = {
  vi: {
    pageTitle: "Điều độ ga tàu HTTP",
    heading: "Điều độ ga tàu HTTP",
    subtitle: "Chạm trực tiếp vào thiết bị 3D hoặc dùng phím 1 đến 4 để giữ ga chạy mượt qua 4 đợt tải.",
    sceneLabel: "Sân điều độ Load Balancer 3D tương tác",
    hint3d: "Chạm thiết bị 3D hoặc bấm 1-4",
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
    resultPayloadHint: "Ghi nhận theo định dạng {playKey} (giới hạn 0 đến 99 điểm lỡ mỗi đợt).",
    resultZeroMiss: "Mượt (0 lỗi)",
    resultWaveMiss: "{count} lỗi lỡ",
  },
  en: {
    pageTitle: "HTTP Railway Dispatch",
    heading: "HTTP Railway Dispatch",
    subtitle: "Click the 3D yard props directly or press keys 1 to 4 to keep traffic smooth through 4 waves.",
    sceneLabel: "Interactive 3D Load Balancer dispatch yard",
    hint3d: "Click 3D props or press 1-4",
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
    resultPayloadHint: "Recorded in {playKey} format (clamped 0 to 99 misses per wave).",
    resultZeroMiss: "Clean (0 misses)",
    resultWaveMiss: "{count} misses",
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
