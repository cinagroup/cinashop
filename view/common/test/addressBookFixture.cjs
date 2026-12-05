const row = (change = {}) => ({
  id: 91, uid: 11, real_name: '测试收货人', phone: '13800000000', province: '测试省', city: '测试市', district: '测试区',
  street: '测试街道', city_id: 400, detail: '测试门牌', is_default: 0, is_del: 0, post_code: 123456, latitude: '', longitude: '',
  ...change,
});
const region = (id, pid, level, label, more = false) => ({
  id, value: id, pid, level, label, parent_name: '', ...(more ? { children: [], loading: false, _loading: false } : {}),
});
const tree = {
  0: [region(100, 0, 1, '测试省', true), region(101, 0, 1, '其他省', true)],
  100: [region(200, 100, 2, '测试市', true)],
  200: [region(300, 200, 3, '测试区', true), region(301, 200, 3, '测试县')],
  300: [region(400, 300, 4, '测试街道'), region(401, 300, 4, '其他街道')],
  101: [region(201, 101, 2, '其他市', true)],
  201: [region(302, 201, 3, '其他区')],
};
const detail = (change = {}) => ({ ...row(change), city_list: [tree[0][0], tree[100][0], tree[200][0], tree[300][0]] });
const payload = (change = {}) => ({ real_name: '测试收货人', phone: '13800000000', detail: '测试门牌',
  province: '测试省', city: '测试市', district: '测试区', street: '测试街道', city_id: 400, is_default: 0,
  post_code: 0, latitude: '', longitude: '', ...change });
const fill = view => { Object.assign(view.state.form, { real_name: '测试收货人', phone: '13800000000', detail: '测试门牌' }); };
const choose = async (view, street = true) => {
  await view.pick(0, 100); await view.pick(1, 200); await view.pick(2, street ? 300 : 301);
  if (street) await view.pick(3, 400);
};
module.exports = { row, region, tree, detail, payload, fill, choose };
