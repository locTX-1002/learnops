/** Email vừa gõ ở trang đăng nhập, mang sang trang quên mật khẩu (TC-114). Không đặt trên URL để email không lọt vào log và lịch sử. */
let carried = "";

export const carriedEmail = {
  get: () => carried,
  set: (email: string) => {
    carried = email.trim();
  },
};
