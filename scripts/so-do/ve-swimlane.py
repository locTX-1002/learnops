"""Vẽ 6 swimlane đợt 1 (UC-01..UC-06) ra docs/so-do/anh/swimlane-uc-0X.png.

Chạy: python scripts/so-do/ve-swimlane.py   (cần Pillow)
Quy tắc (kiem_tra): mỗi lane >= 2 ô, đúng 1 ô Kết thúc, ô thoi >= 2 nhánh,
mọi ô trừ Kết thúc có lối ra, mỗi dòng chữ <= 28 ký tự. doi-chieu-kien-truc.py gọi kiem_tra().
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from swim import PAD, Diagram, N  # noqa: E402

REPO = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
ANH = os.path.join(REPO, 'docs', 'so-do', 'anh')
ND, WEB, API, NGOAI = 'Người dùng', 'Web + BFF', 'API', 'Job nền'


def phai(d):  # đường gom bên phải sơ đồ
    return PAD + sum(w for _, w in d.lanes) - 10


def trai(_):
    return PAD + 10


def uc01():
    d = Diagram('UC-01 · Đăng ký (xác minh email trước)', [('Khách', 200), (WEB, 250), (API, 270), ('Email', 230)])
    d.row(N('k1', 0, 'start', 'Nhập email đăng ký'))
    d.row(N('w1', 1, 'proc', 'Gửi yêu cầu\nkèm IP thật'))
    d.row(N('f1', 1, 'fail', 'Báo lý do từ chối'), N('a1', 2, 'dec', 'Còn chỗ và chưa\nvượt giới hạn?'))
    d.row(N('a2', 2, 'dec', 'Email đã có\ntài khoản?'), N('e2', 3, 'proc', 'Gửi thư đã có tài khoản,\nmàn hình báo như thường'))
    d.row(N('e1', 3, 'proc', 'Gửi link 24 giờ\nvà mã 6 số'))
    d.row(N('w2', 1, 'proc', 'Báo kiểm tra email,\nhiện ô nhập mã'))
    d.row(N('k2', 0, 'proc', 'Mở link hoặc\ngõ mã'))
    d.row(N('f2', 1, 'fail', 'Báo hết hạn,\ncho gửi lại'), N('a3', 2, 'dec', 'Link hoặc mã\ncòn hạn?'))
    d.row(N('k3', 0, 'proc', 'Đặt mật khẩu'))
    d.row(N('a4', 2, 'proc', 'Tạo tài khoản\nđã xác minh'))
    d.row(N('w3', 1, 'proc', 'Đặt cookie phiên,\nvào Tổng quan'))
    d.row(N('end', 1, 'end', 'Kết thúc'))
    d.edge('k1', 'b', 'w1', 't')
    d.edge('w1', 'b', 'a1', 't')
    d.edge('a1', 'l', 'f1', 'r', 'Không')
    d.edge('a1', 'b', 'a2', 't', 'Có')
    d.edge('a2', 'r', 'e2', 'l', 'Có')
    d.edge('a2', 'b', 'e1', 't', 'Không')
    d.edge('e1', 'b', 'w2', 't')
    d.edge('e2', 'r', 'end', 'r', midx=phai(d))
    d.edge('w2', 'b', 'k2', 't')
    d.edge('k2', 'b', 'a3', 't')
    d.edge('a3', 'l', 'f2', 'r', 'Không')
    d.edge('a3', 'b', 'k3', 't', 'Có')
    d.edge('k3', 'b', 'a4', 't')
    d.edge('a4', 'b', 'w3', 't')
    d.edge('w3', 'b', 'end', 't')
    d.edge('f1', 'l', 'end', 'l', midx=trai(d))
    d.edge('f2', 'l', 'end', 'l', midx=trai(d))
    return d


def uc02():
    d = Diagram('UC-02 · Đăng nhập bằng email và mật khẩu', [('Khách', 200), (WEB, 260), (API, 400)])
    d.row(N('k1', 0, 'start', 'Nhập email,\nmật khẩu'))
    d.row(N('w1', 1, 'proc', 'Kiểm nguồn gửi,\ngửi kèm IP thật'))
    d.row(N('f1', 1, 'fail', 'Báo chờ mở khóa,\ngợi ý đặt lại'), N('a1', 2, 'dec', 'Email và IP\nđang bị khóa?', cx=.72))
    d.row(N('f2', 1, 'fail', 'Báo sai email\nhoặc mật khẩu'), N('a3', 2, 'proc', 'Tăng số lần sai,\nđủ 5 lần thì khóa', cx=.21), N('a2', 2, 'dec', 'Mật khẩu đúng?', cx=.72))
    d.row(N('a4', 2, 'proc', 'Tạo phiên,\ntrả token cho BFF', cx=.72))
    d.row(N('w2', 1, 'proc', 'Lưu token mã hóa,\nđặt cookie phiên'))
    d.row(N('k2', 0, 'proc', 'Về trang đang\nmở dở'))
    d.row(N('end', 1, 'end', 'Kết thúc'))
    d.edge('k1', 'b', 'w1', 't')
    d.edge('w1', 'b', 'a1', 't')
    d.edge('a1', 'l', 'f1', 'r', 'Có')
    d.edge('a1', 'b', 'a2', 't', 'Không')
    d.edge('a2', 'l', 'a3', 'r', 'Không')
    d.edge('a3', 'l', 'f2', 'r')
    d.edge('a2', 'b', 'a4', 't', 'Có')
    d.edge('a4', 'b', 'w2', 't')
    d.edge('w2', 'b', 'k2', 't')
    d.edge('k2', 'b', 'end', 'l')
    d.edge('f1', 'l', 'end', 'l', midx=trai(d))
    d.edge('f2', 'l', 'end', 'l', midx=trai(d))
    return d


def uc03():
    d = Diagram('UC-03 · Quên mật khẩu', [('Khách', 200), (WEB, 260), (API, 330)])
    d.row(N('k1', 0, 'start', 'Nhập email ở\nQuên mật khẩu'))
    d.row(N('w1', 1, 'proc', 'Gửi yêu cầu\nkèm IP thật'))
    d.row(N('w3', 1, 'proc', 'Vẫn báo y hệt,\nkhông gửi email'), N('a1', 2, 'dec', 'Có tài khoản và\nchưa vượt giới hạn?'))
    d.row(N('a2', 2, 'proc', 'Tạo link một lần\n30 phút, gửi email'))
    d.row(N('w4', 1, 'proc', 'Báo: nếu email tồn tại,\nlink đã được gửi'))
    d.row(N('k2', 0, 'proc', 'Mở link, nhập\nmật khẩu mới'))
    d.row(N('f1', 1, 'fail', 'Báo link hết hạn'), N('a3', 2, 'dec', 'Link còn hạn?'))
    d.row(N('a4', 2, 'proc', 'Đổi mật khẩu,\nthu hồi mọi phiên'))
    d.row(N('w2', 1, 'proc', 'Đặt cookie phiên,\nvào Tổng quan'))
    d.row(N('end', 1, 'end', 'Kết thúc'))
    d.edge('k1', 'b', 'w1', 't')
    d.edge('w1', 'b', 'a1', 't')
    d.edge('a1', 'l', 'w3', 'r', 'Không')
    d.edge('w3', 'l', 'end', 'l', midx=trai(d))
    d.edge('a1', 'b', 'a2', 't', 'Có')
    d.edge('a2', 'b', 'w4', 't')
    d.edge('w4', 'b', 'k2', 't')
    d.edge('k2', 'b', 'a3', 't')
    d.edge('a3', 'l', 'f1', 'r', 'Không')
    d.edge('a3', 'b', 'a4', 't', 'Có')
    d.edge('a4', 'b', 'w2', 't')
    d.edge('w2', 'b', 'end', 't')
    d.edge('f1', 'l', 'end', 'l', midx=trai(d))
    return d


def uc04():
    d = Diagram('UC-04 · Xóa một tuần trong lộ trình', [(ND, 220), (WEB, 240), (API, 420)])
    d.row(N('n1', 0, 'start', 'Bấm Xóa tuần'))
    d.row(N('n2', 0, 'proc', 'Chọn: chuyển mục\nhay bỏ thùng rác'), N('w1', 1, 'dec', 'Tuần còn mục?'))
    d.row(N('a1', 2, 'dec', 'Cấu trúc lộ trình\ncòn mới nhất?', cx=.32), N('a5', 2, 'fail', 'Từ chối: vừa đổi\nở nơi khác', cx=.8))
    d.row(N('a2', 2, 'proc', 'Xóa mềm tuần, xử lý\nmục, tính lại phần trăm', cx=.32))
    d.row(N('w2', 1, 'proc', 'Hiện Hoàn tác\ntrong 10 giây'))
    d.row(N('n3', 0, 'dec', 'Bấm Hoàn tác?'), N('a3', 2, 'proc', 'Khôi phục cả lô', cx=.32))
    d.row(N('end', 1, 'end', 'Kết thúc'))
    d.edge('n1', 'b', 'w1', 't')
    d.edge('w1', 'l', 'n2', 'r', 'Có')
    d.edge('w1', 'b', 'a1', 't', 'Không')
    d.edge('n2', 'b', 'a1', 'l')
    d.edge('a1', 'r', 'a5', 'l', 'Không')
    d.edge('a1', 'b', 'a2', 't', 'Có')
    d.edge('a2', 'b', 'w2', 't')
    d.edge('w2', 'b', 'n3', 't')
    d.edge('n3', 'r', 'a3', 'l', 'Có')
    d.edge('n3', 'b', 'end', 'l', 'Không')
    d.edge('a3', 'b', 'end', 'r')
    d.edge('a5', 'r', 'end', 'r', midx=phai(d))
    return d


def uc05():
    d = Diagram('UC-05 · Soạn ghi chú và tự lưu', [(ND, 220), (WEB, 460), (API, 310)])
    d.row(N('n1', 0, 'start', 'Gõ markdown'))
    d.row(N('w1', 1, 'proc', 'Xem trước, đã lọc script', cx=.3))
    d.row(N('w2', 1, 'proc', 'Ngừng gõ 2 giây: gửi\nbản lưu kèm phiên bản', cx=.3))
    d.row(N('w3', 1, 'dec', 'Có mạng và\nAPI đang thức?', cx=.3), N('w4', 1, 'proc', 'Giữ nháp trên máy,\nchờ thử lại', cx=.77))
    d.row(N('w6', 1, 'proc', 'Hiện hai bản', cx=.77), N('a1', 2, 'dec', 'Phiên bản khớp?'))
    d.row(N('n2', 0, 'proc', 'Chọn bản giữ lại'), N('a2', 2, 'proc', 'Lưu nguyên nội dung,\ntăng phiên bản'))
    d.row(N('w5', 1, 'proc', 'Hiện Đã lưu', cx=.3))
    d.row(N('end', 1, 'end', 'Kết thúc', cx=.3))
    d.edge('n1', 'b', 'w1', 't')
    d.edge('w1', 'b', 'w2', 't')
    d.edge('w2', 'b', 'w3', 't')
    d.edge('w3', 'r', 'w4', 'l', 'Không')
    d.edge('w4', 'r', 'w2', 'r', midx=PAD + 220 + 460 - 12)
    d.edge('w3', 'b', 'a1', 't', 'Có')
    d.edge('a1', 'l', 'w6', 'r', 'Không')
    d.edge('w6', 'l', 'n2', 't')
    d.edge('a1', 'b', 'a2', 't', 'Có')
    d.edge('a2', 'b', 'w5', 't')
    d.edge('w5', 'b', 'end', 't')
    d.edge('n2', 'b', 'end', 'l')
    return d


def uc06():
    d = Diagram('UC-06 · Xóa, khôi phục và xóa vĩnh viễn', [(ND, 220), (WEB, 220), (API, 380), (NGOAI, 230)])
    d.row(N('n1', 0, 'start', 'Bấm xóa'))
    d.row(N('a1', 2, 'proc', 'Xóa mềm cả lô,\nghi nhật ký', cx=.3))
    d.row(N('w1', 1, 'proc', 'Hiện Hoàn tác\ntrong 10 giây'))
    d.row(N('n2', 0, 'dec', 'Bấm Hoàn tác?'), N('a2', 2, 'proc', 'Khôi phục ngay', cx=.3))
    d.row(N('w2', 1, 'proc', 'Hiện Thùng rác,\nmỗi lô một dòng'))
    d.row(N('n3', 0, 'dec', 'Bấm Khôi phục?'), N('a3', 2, 'dec', 'Mục cha còn?', cx=.3), N('a5', 2, 'fail', 'Báo cần khôi phục\ncha trước', cx=.8))
    d.row(N('a4', 2, 'proc', 'Khôi phục cả lô', cx=.3))
    d.row(N('n4', 0, 'dec', 'Bấm Xóa\nvĩnh viễn?'), N('a6', 2, 'proc', 'Xóa cứng ngay', cx=.3))
    d.row(N('j1', 3, 'dec', 'Quá 30 ngày?'))
    d.row(N('j2', 3, 'proc', 'Xóa cứng,\nghi nhật ký'))
    d.row(N('end', 2, 'end', 'Kết thúc', cx=.3))
    R = phai(d)
    d.edge('n1', 'b', 'a1', 't')
    d.edge('a1', 'b', 'w1', 't')
    d.edge('w1', 'b', 'n2', 't')
    d.edge('n2', 'r', 'a2', 'l', 'Có')
    d.edge('n2', 'b', 'w2', 't', 'Không')
    d.edge('w2', 'b', 'n3', 't')
    d.edge('n3', 'r', 'a3', 'l', 'Có')
    d.edge('a3', 'r', 'a5', 'l', 'Không')
    d.edge('a3', 'b', 'a4', 't', 'Có')
    d.edge('n3', 'b', 'n4', 't', 'Không')
    d.edge('n4', 'r', 'a6', 'l', 'Có')
    d.edge('n4', 'b', 'j1', 't', 'Không')
    d.edge('j1', 'b', 'j2', 't', 'Có')
    d.edge('j1', 'l', 'end', 't', 'Không')
    d.edge('j2', 'b', 'end', 'r')
    for s in ('a2', 'a4', 'a5', 'a6'):
        d.edge(s, 'r', 'end', 'r', midx=R)
    return d


SO_DO = {'swimlane-uc-01': uc01, 'swimlane-uc-02': uc02, 'swimlane-uc-03': uc03,
         'swimlane-uc-04': uc04, 'swimlane-uc-05': uc05, 'swimlane-uc-06': uc06}


def kiem_tra():
    loi = []
    for ten, ham in SO_DO.items():
        d = ham()
        nut = [n for hang in d.rows for n in hang]
        ra = {}
        for e in d.edges:
            ra.setdefault(e['src'], []).append(e['dst'])
            if e['dst'] not in d.byid: loi.append(f'{ten}: cạnh tới ô không có {e["dst"]}')
        for i, (lane, _) in enumerate(d.lanes):
            so = sum(1 for n in nut if n['lane'] == i and n['kind'] != 'end')
            if so < 2: loi.append(f'{ten}: lane {lane} chỉ có {so} ô')
        ket = [n for n in nut if n['kind'] == 'end']
        if len(ket) != 1: loi.append(f'{ten}: có {len(ket)} ô Kết thúc')
        for n in nut:
            if n['kind'] == 'end': continue
            if n['id'] not in ra: loi.append(f'{ten}: ô {n["id"]} không có lối ra')
            if n['kind'] == 'dec' and len(ra.get(n['id'], ())) < 2: loi.append(f'{ten}: ô thoi {n["id"]} ít hơn 2 nhánh')
            for dong in n['text'].split('\n'):
                if len(dong) > 28: loi.append(f'{ten}: ô {n["id"]} dòng dài {len(dong)} ký tự')
    return loi


if __name__ == '__main__':
    loi = kiem_tra()
    for l in loi: print('✗', l)
    if loi: sys.exit(1)
    for ten, ham in SO_DO.items():
        ham().png(os.path.join(ANH, ten + '.png'))
        print('đã vẽ', ten)
