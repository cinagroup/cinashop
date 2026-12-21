import { deliveryExportPrefix, deliveryExportTarget, deliveryExportTemplate } from './AdminLegacyDeliveryExportInput';

// These explicit grants have no legacy menu alias.
// Do not create new page/path fallbacks or reinterpret old numeric menu ids.
export const legacyDirectActions = [
  { path: '/adminapi/supplier/order/scan_list', group: 'order', key: 'platform_cashier_records.view', label: '在供应商统计页核对平台线下收银记录' },
  { path: '/adminapi/supplier/order/offline_scan', group: 'order', key: 'platform_cashier_code.view', label: '在供应商统计页获取平台线下收银码' },
  { path: '/adminapi/serve/sms_config/edit_basics', group: 'notification', key: 'sms_reminders.manage', label: '维护平台短信提醒开关' },
  { path: '/adminapi/user/user_level/task/:level_id', group: 'level', key: 'level_task.view', label: '查看普通会员等级任务' },
  { path: '/adminapi/user/user_level/save_task', group: 'level', key: 'level_task.manage', label: '维护普通会员等级任务', method: 'POST' },
  { path: '/adminapi/finance/extract/:id', group: 'extract', key: 'extract_correction.manage', label: '按申请人确认更正待审核提现的收款资料', method: 'PUT' },
  { path: '/adminapi/serve/captcha', group: 'notification', key: 'serve_captcha.manage', label: '发送一号通平台验证码', method: 'POST' },
  { path: '/adminapi/serve/checkCode', group: 'notification', key: 'serve_code_check.manage', label: '校验一号通平台验证码', method: 'POST' },
  { path: '/adminapi/notify/sms/captcha', group: 'notification', key: 'sms_captcha.manage', label: '发送短信账号验证码', method: 'POST' },
  { path: '/adminapi/notify/sms/temp', group: 'notification', key: 'sms_template_apply.manage', label: '申请通知短信模板', method: 'POST' },
  { path: '/adminapi/serve/sms/open', group: 'notification', key: 'serve_sms_open.manage', label: '开通一号通短信服务', method: 'GET' },
  { path: '/adminapi/serve/sms/sign', group: 'notification', key: 'serve_sms_sign.manage', label: '修改一号通短信签名', method: 'PUT' },
  { path: '/adminapi/serve/sms/apply', group: 'notification', key: 'serve_sms_apply.manage', label: '申请一号通短信模板', method: 'POST' },
  { path: '/adminapi/agent/promoter/mode/:type', group: 'distribution', key: 'promoter_mode.view', label: '查看推广员已发布的推广方式' },
  { path: '/adminapi/download', group: 'attachment', key: 'attachment_download.view', label: '下载平台素材中心原图' },
  { path: '/adminapi/r', group: 'legacy_runtime', key: 'route_directory.view', label: '查看本人权限下的后台路由地址' },
  { path: '/adminapi/marketing/point_record', group: 'integral_log', key: 'point_record.view', label: '查阅积分流水内部备注' },
  { path: '/adminapi/marketing/point_record/remark/:id', group: 'integral_log', key: 'point_record_remark.manage', label: '修改积分流水内部备注', method: 'POST' },
  { path: '/adminapi/live/room/add', group: 'live_broadcast', key: 'live_room_create.manage', label: '创建微信直播间', method: 'POST' },
  { path: '/adminapi/live/goods/del/:id', group: 'live_broadcast', key: 'live_goods_delete.manage', label: '删除微信直播商品', method: 'DELETE' },
  { path: '/adminapi/live/goods/add', group: 'live_broadcast', key: 'live_goods_publish.manage', label: '添加提审或修改微信直播商品', method: 'POST' },
  { path: '/adminapi/live/goods/create', group: 'live_broadcast', key: 'live_goods_author.manage', label: '生成直播商品草稿', method: 'POST' },
  { path: '/adminapi/live/room/add_goods', group: 'live_broadcast', key: 'live_room_goods.manage', label: '向微信直播间导入商品', method: 'POST' },
  { path: '/adminapi/live/goods/audit/:id', group: 'live_broadcast', key: 'live_goods_review.manage', label: '重新提审或撤回直播商品', method: 'GET' },
  { path: '/adminapi/notify/sms/public_temp', group: 'notification', key: 'sms_public_templates.view', label: '查看短信公共模板与拥有状态' },
  { path: '/adminapi/notify/sms/price', group: 'notification', key: 'sms_price.view', label: '查看短信条数套餐报价' },
  { path: '/adminapi/notify/sms/logout', group: 'notification', key: 'sms_logout.manage', label: '退出平台短信管理账号', method: 'GET' },
  { path: '/adminapi/notify/sms/register', group: 'notification', key: 'sms_register.manage', label: '注册平台短信账号', method: 'POST' },
  { path: '/adminapi/notify/sms/config', group: 'notification', key: 'sms_connect.manage', label: '登录平台短信账号并领取公共模板', method: 'POST' },
  { path: '/adminapi/notify/sms/is_login', group: 'notification', key: 'sms_login.view', label: '验证平台一号通短信账号登录状态' },
  { path: '/adminapi/notify/sms/data', group: 'notification', key: 'sms_account.view', label: '查看短信账号状态与签名' },
  { path: '/adminapi/notify/sms/number', group: 'notification', key: 'sms_quota.view', label: '查看短信剩余条数' },
  { path: '/adminapi/notify/sms/temp', group: 'notification', key: 'sms_notification_templates.view', label: '查看通知短信模板' },
  { path: '/adminapi/serve/sms/temps', group: 'notification', key: 'sms_templates.view', label: '查看一号通短信模板' },
  { path: '/adminapi/serve/sms/apply_record', group: 'notification', key: 'sms_applications.view', label: '查看一号通短信模板申请记录' },
  { path: '/adminapi/serve/opn_express', group: 'waybill', key: 'serve_express_open.manage', label: '开通平台电子面单并配置发件资料', method: 'POST' },
  { path: '/adminapi/serve/open', group: 'waybill', key: 'serve_open.manage', label: '开通一号通物流查询或商品复制', method: 'GET' },
  { path: '/adminapi/serve/meal_list', group: 'waybill', key: 'serve_meals.view', label: '查询一号通服务套餐报价' },
  { path: '/adminapi/serve/register', group: 'waybill', key: 'serve_register.manage', label: '注册一号通平台账号', method: 'POST' },
  { path: '/adminapi/app/wechat/push', group: 'wechat_content', key: 'wechat_push.manage', label: '向已核验的公众号会员推送图文首篇', method: 'POST' },
  { path: '/adminapi/serve/modify', group: 'waybill', key: 'serve_password.manage', label: '修改旧一号通平台密码', method: 'POST' },
  { path: '/adminapi/serve/update_phone', group: 'waybill', key: 'serve_phone.manage', label: '换绑旧一号通平台手机', method: 'POST' },
  { path: '/adminapi/notify/sms/pay_code', group: 'notification', key: 'sms_pay_code.manage', label: '申请旧短信套餐支付码', method: 'POST' },
  { path: '/adminapi/serve/pay_meal', group: 'waybill', key: 'serve_meal_code.manage', label: '申请一号通套餐支付码', method: 'POST' },
  { path: '/adminapi/serve/login', group: 'waybill', key: 'serve_login.manage', label: '登录旧一号通平台账号', method: 'POST' },
  { path: '/adminapi/serve/info', group: 'waybill', key: 'serve_account.view', label: '查看一号通平台账号和服务余量' },
  { path: '/adminapi/serve/dump_open', group: 'waybill', key: 'serve_dump.view', label: '核对一号通电子面单开通状态' },
  { path: '/adminapi/serve/record', group: 'waybill', key: 'serve_records.view', label: '查询平台一号通物流消费记录' },
  { path: '/adminapi/serve/export_all', group: 'waybill', key: 'serve_carriers.view', label: '查询平台一号通物流公司目录' },
  { path: '/adminapi/serve/export_temp', group: 'waybill', key: 'serve_templates.view', label: '查询平台一号通物流模板目录' },
  { path: '/adminapi/setting/config/upload', group: 'config', key: 'config_image_upload.manage', label: '上传商城基础配置图片', method: 'POST' },
  { path: '/adminapi/system/file', group: 'system', key: 'file_history.view', label: '查看历史文件校验快照' },
  { path: '/adminapi/setting/config/storage/synch/:type', group: 'attachment', key: 'storage_sync.manage', label: '同步云存储空间清单', method: 'PUT' },
  { path: '/adminapi/setting/config/storage/save_type/:type', group: 'attachment', key: 'storage_type.manage', label: '恢复平台直传配置', method: 'GET' },
  { path: '/adminapi/setting/config/storage/form/:type', group: 'attachment', key: 'storage_profile.manage', label: '维护历史云存储配置' },
  { path: '/adminapi/setting/config/storage/create/:type', group: 'attachment', key: 'storage_create.manage', label: '登记历史云存储空间' },
  { path: '/adminapi/setting/config/storage/status/:id', group: 'attachment', key: 'storage_status.manage', label: '启停历史云存储记录', method: 'PUT' },
  { path: '/adminapi/setting/config/storage/domain/:id', group: 'attachment', key: 'storage_domain.manage', label: '维护停用的历史云存储域名' },
  { path: '/adminapi/setting/config/storage/:id', group: 'attachment', key: 'storage_delete.manage', label: '删除停用的历史云存储记录', method: 'DELETE' },
  { path: '/adminapi/setting/city/del/:city_id', group: 'config', key: 'city_removal.manage', label: '撤销新建的未使用地区', method: 'DELETE' },
  { path: '/adminapi/setting/city/save', group: 'config', key: 'city_definition.manage', label: '维护平台行政区划', method: 'POST' },
  { path: '/adminapi/setting/city/clean_cache', group: 'config', key: 'city_cache.manage', label: '清除平台地区缓存', method: 'GET' },
  { path: '/adminapi/system/replace_site_url', group: 'system', key: 'upload_origin.manage', label: '更换平台旧上传资源域名', method: 'POST' },
  { path: '/adminapi/queue/again/do_queue/:id/:type', group: 'legacy_runtime', key: 'queue_retry.manage', label: '重试旧发货任务', method: 'GET' },
  { path: '/adminapi/queue/stop/wrong_queue/:id', group: 'legacy_runtime', key: 'queue_stop.manage', label: '停止未签发的旧电子面单任务', method: 'GET' },
  { path: '/adminapi/queue/del/wrong_queue/:id/:type', group: 'legacy_runtime', key: 'queue_clear.manage', label: '清除旧异常任务队列', method: 'GET' },
  { path: '/adminapi/system/timer/save', group: 'legacy_runtime', key: 'shelf_schedule.create', label: '新增商品自动上下架任务', method: 'POST' },
  { path: '/adminapi/system/timer/update/:id', group: 'legacy_runtime', key: 'shelf_schedule.update', label: '更新商品自动上下架任务', method: 'POST' },
  { path: '/adminapi/system/timer/set_show/:id/:is_show', group: 'legacy_runtime', key: 'shelf_timer.manage', label: '切换商品自动上下架任务', method: 'GET' },
  { path: '/adminapi/system/timer/del/:id', group: 'legacy_runtime', key: 'timer_delete.manage', label: '删除已关闭的旧定时任务', method: 'GET' },
  { path: '/adminapi/system/clear/:type', group:'system', key:'product_recycle_clear.manage', label:'清空平台自营商品回收站', method:'GET' },
  { path: '/adminapi/system/refresh_cache/log', group: 'system', key: 'system_log_archive.manage', label: '归档平台旧操作日志', method: 'GET' },
  { path: '/adminapi/system/hot_product_stock', group: 'system', key: 'marketing_stock_warm.manage', label: '预热营销商品库存', method: 'POST' },
  { path: '/adminapi/system/refresh_cache/cache', group: 'system', key: 'system_cache.manage', label: '清除平台系统缓存', method: 'GET' },
  { path: '/adminapi/system/backup/backup', group: 'system', key: 'database_backup_create.manage', label: '创建已批准的加密表备份', method: 'PUT' },
  { path: '/adminapi/system/backup/import', group: 'system', key: 'database_backup_import.manage', label: '从已批准的加密表备份恢复数据', method: 'POST' },
  { path: '/adminapi/system/backup/optimize', group: 'system', key: 'database_optimize.manage', label: '按审批整理单表和更新统计', method: 'PUT' },
  { path: '/adminapi/system/backup/repair', group: 'system', key: 'database_repair.manage', label: '按审批重建单表索引', method: 'PUT' },
  { path: '/adminapi/system/backup/del_file', group: 'system', key: 'database_backup_erase.manage', label: '擦除已审批的加密备份', method: 'DELETE' },
  { path: '/adminapi/backup/download', group: 'system', key: 'database_backup_download.manage', label: '下载已审批的加密备份', method: 'GET' },
  { path: '/adminapi/system/backup/file_list', group: 'system', key: 'database_backups.view', label: '查看数据库备份文件目录' },
  { path: '/adminapi/system/backup', group: 'system', key: 'database_catalog.view', label: '查看商城数据表和字段结构' },
  { path: '/adminapi/product/product/thorough/:id', group: 'product', key: 'product_purge.manage', label: '彻底删除回收站自营商品', method: 'DELETE' },
  { path: '/adminapi/product/import_erp_product', group:'product', key:'product_erp_import.manage', label:'导入 ERP 自营商品', method:'POST' },
  { path: '/adminapi/product/product/import_card', group: 'product', key: 'product_card_import.manage', label: '解析平台商品卡密文件' },
  { path: '/adminapi/store/store/login/:id', group: 'store', key: 'store_login.manage', label: '申请门店主管理员登录码', method: 'GET' },
  { path: '/adminapi/store/store/reset_admin/:id', group: 'store', key: 'store_account.manage', label: '创建或重置门店管理员账号' },
  { path: '/adminapi/store/erp/shop', group: 'store', key: 'erp_shop.view', label: '查询平台 ERP 门店目录' },
  { path: '/adminapi/order/refund_integral/:id', group: 'refund', key: 'order_integral_refund.manage', label: '核对和补退自营订单抵扣积分' },
  { path: '/adminapi/supplier/order/refund_integral/:id', group: 'refund', key: 'supplier_order_integral_refund.manage', label: '代管供应商补退订单抵扣积分' },
  { path: '/adminapi/work/channel/code/:id', group: 'enterprise_wechat', key: 'work_channel_name.manage', label: '修改企微渠道码本地名称', method: 'PUT' },
  { path: '/adminapi/work/channel/code/:id', group: 'enterprise_wechat', key: 'work_channel_archive.manage', label: '归档无关联本地渠道码', method: 'DELETE' },
  { path: '/adminapi/setting/config/:id', group: 'config', key: 'config_removal.manage', label: '撤销本人补建的停用备案号', method: 'DELETE' },
  { path: '/adminapi/file/online/upload', group: 'attachment', key: 'attachment_remote.manage', label: '从受信图片站导入平台素材', method: 'POST' },
  { path: '/adminapi/file/scan/qrcode', group: 'attachment', key: 'attachment_scan.manage', label: '签发、查看和撤销扫码上传', method: 'GET' },
  { path: '/adminapi/product/crawl/save', group: 'product', key: 'product_collect_save.manage', label: '保存平台采集商品', method: 'POST' },
  { path: '/adminapi/product/copy', group: 'product', key: 'product_collect.manage', label: '使用平台额度采集外部商品资料', method: 'POST' },
  { path: '/adminapi/product/copy_config', group: 'product', key: 'product_copy_config.view', label: '查看商品采集接口配置' },
  { path: '/adminapi/work/channel/code/client', group: 'enterprise_wechat', key: 'work_channel_clients.view', label: '查看企微渠道关联客户' },
  { path: '/adminapi/notify/sms/record', group: 'notification', key: 'sms_record.view', label: '查看短信发送时间和记录状态' },
  { path: '/adminapi/notify/sms/temp/create', group: 'notification', key: 'sms_application_form.view', label: '查看短信模板申请表' },
  { path: '/adminapi/order/kuaidi_coms', group: 'waybill', key: 'shipment_catalog.view', label: '查询商家寄件业务类型' },
  { path: '/adminapi/order/delivery_order/cancelForm/:id', group: 'order', key: 'city_delivery_cancel_form.view', label: '查看同城配送取消原因表单' },
  { path: '/adminapi/order/delivery_order/cancel/:id', group: 'order', key: 'city_delivery_cancel.manage', label: '确认达达配送取消及实际扣费', method: 'POST' },
  { path: '/adminapi/order/delivery_order/:id', group: 'order', key: 'city_delivery_archive.manage', label: '归档已结束的同城配送记录', method: 'DELETE' },
  { path: '/adminapi/order/shipment_cancel_order/:id', group: 'waybill', key: 'shipment_cancel.manage', label: '取消平台商家寄件', method: 'POST' },
  { path: '/adminapi/order/price', group: 'waybill', key: 'shipment_quote.view', label: '查询商家寄件金额', method: 'POST' },
  { path: '/adminapi/order/hand/batch_delivery', group: 'order', key: 'manual_dispatch.manage', label: '自营订单手动批量发货', method: 'GET' },
  { path: '/adminapi/supplier/order/hand/batch_delivery', group: 'order', key: 'supplier_manual_dispatch.manage', label: '代管供应商手动批量发货', method: 'GET' },
  { path: '/adminapi/order/other/batch_delivery', group: 'order', key: 'order_batch_dispatch.manage', label: '自营订单自动批量发货', method: 'POST' },
  { path: '/adminapi/order/write/form/:id', group: 'order', key: 'card_writeoff.manage', label: '门店卡项核销' },
  { path: '/adminapi/order/write', group: 'order', key: 'order_scan.manage', label: '平台扫码整单核销', method: 'POST' },
  { path: '/adminapi/supplier/order/write', group: 'order', key: 'supplier_order_scan.manage', label: '平台代管供应商扫码整单核销', method: 'POST' },
  { path: '/adminapi/order/write_update/:order_id', group: 'order', key: 'order_writeoff.manage', label: '平台按单核销', method: 'PUT' },
  { path: '/adminapi/supplier/order/write_update/:order_id', group: 'order', key: 'supplier_order_writeoff.manage', label: '平台代管供应商按单核销', method: 'PUT' },
  { path: '/adminapi/order/delivery/:id', group: 'order', key: 'order_dispatch.manage', label: '自营订单整单发货', method: 'PUT' },
  { path: '/adminapi/order/split_delivery/:id', group: 'order', key: 'order_split_dispatch.manage', label: '自营订单拆单发货', method: 'PUT' },
  { path: '/adminapi/supplier/order/delivery/:id', group: 'order', key: 'supplier_order_dispatch.manage', label: '代管供应商整单发货', method: 'PUT' },
  { path: '/adminapi/supplier/order/split_delivery/:id', group: 'order', key: 'supplier_order_split_dispatch.manage', label: '代管供应商拆单发货', method: 'PUT' },
  { path: '/adminapi/supplier/order/deliver_remind/:supplier_id/:id', group: 'order', key: 'supplier_delivery_reminder.manage', label: '提醒供应商发货', method: 'PUT' },
  { path: '/adminapi/order/pay_offline/:id', group: 'order', key: 'order_offline.manage', label: '平台确认自营订单线下收款', method: 'POST' },
  { path: '/adminapi/supplier/order/pay_offline/:id', group: 'order', key: 'supplier_order_offline.manage', label: '平台确认供应商订单线下收款', method: 'POST' },
  { path: '/adminapi/order/take/:id', group: 'order', key: 'order_take.manage', label: '平台确认自营订单收货', method: 'PUT' },
  { path: '/adminapi/supplier/order/take/:id', group: 'order', key: 'supplier_order_take.manage', label: '平台确认供应商订单收货', method: 'PUT' },
  { path: '/adminapi/order/del/:id', group: 'order', key: 'order_delete.manage', label: '平台删除已取消的自营订单', method: 'DELETE' },
  { path: '/adminapi/supplier/order/del/:id', group: 'order', key: 'supplier_order_delete.manage', label: '平台删除已取消的供应商订单', method: 'DELETE' },
  { path: '/adminapi/app/routine/syncSubscribe', group: 'notification', key: 'routine_template_sync.manage', label: '同步小程序订阅模板 ID', method: 'GET' },
  { path: '/adminapi/app/wechat/syncSubscribe', group: 'notification', key: 'wechat_template_sync.manage', label: '同步公众号消息模板 ID', method: 'GET' },
  { path: '/adminapi/app/routine/info', group: 'system', key: 'routine_package.view', label: '查看小程序下载页与包版本' },
  { path: '/adminapi/app/routine/download', group: 'system', key: 'routine_package_download.manage', label: '下载当前小程序源码包', method: 'POST' },
  { path: '/adminapi/app/routine/:id', group: 'notification', key: 'routine_template_delete.manage', label: '删除停用且无关联的小程序订阅模板', method: 'DELETE' },
  { path: '/adminapi/app/wechat/template/:id', group: 'notification', key: 'wechat_template_delete.manage', label: '删除停用且无关联的公众号模板', method: 'DELETE' },
  { path: '/adminapi/order/order_dump/:order_id', group: 'waybill', key: 'waybill_label.view', label: '查看已签发自营电子面单' },
  { path: '/adminapi/supplier/order/order_dump/:order_id', group: 'waybill', key: 'supplier_waybill_label.view', label: '代查已签发供应商电子面单' },
  { path: '/adminapi/supplier/order/print/:id', group: 'order', key: 'supplier_order_receipt.manage', label: '在平台设备打印供应商订单小票' },
  { path: '/adminapi/order/print/:id', group: 'order', key: 'order_receipt.manage', label: '确认打印自营订单小票' },
  { path: '/adminapi/supplier/order/invoice/set/:id', group: 'invoice', key: 'supplier_invoice.manage', label: '平台处理供应商订单发票', method: 'POST' },
  { path: '/adminapi/user/user_level/set_value/:id', group: 'level', key: 'level_field.manage', label: '快速编辑普通会员等级字段', method: 'PUT' },
  { path: '/adminapi/user/user_level/read/:id', group: 'level', key: 'level_detail.view', label: '查看平台普通会员等级详情' },
  { path: '/adminapi/setting/get_version', group: 'config', key: 'copyright_settings.view', label: '平台版权展示配置' },
  { path: '/adminapi/refund/agree/:order_id', group: 'refund', key: 'return_approval.manage', label: '自营同意买家寄回商品' },
  { path: '/adminapi/supplier/refund/agree/:order_id', group: 'refund', key: 'supplier_return_approval.manage', label: '供应商同意买家寄回商品' },
  { path: '/adminapi/refund/refund/:id', group: 'refund', key: 'refund_review_submit.manage', label: '自营售后申请审批提交', method: 'PUT' },
  { path: '/adminapi/supplier/refund/refund/:id', group: 'refund', key: 'supplier_refund_review_submit.manage', label: '供应商售后申请审批提交', method: 'PUT' },
  { path: '/adminapi/refund/refund/:id', group: 'refund', key: 'refund_review_form.view', label: '自营售后申请审批表单' },
  { path: '/adminapi/supplier/refund/refund/:id', group: 'refund', key: 'supplier_refund_review_form.view', label: '供应商售后申请审批表单' },
  { path: '/adminapi/supplier/order/delivery/list', group: 'order', key: 'supplier_delivery.view', label: '代查供应商配送员' },
  { path: '/adminapi/setting/usermenu_data/create', group: 'config', key: 'user_menu_group.manage', label: '维护个人中心菜单组合数据' },
  { path: '/adminapi/setting/seckill_data/create', group: 'config', key: 'seckill_group.manage', label: '维护旧秒杀时段组合数据' },
  { path: '/adminapi/order/open/refund/:id', group: 'refund', key: 'order_item_refund.manage', label: '自营订单按件报价并确认退款', method: 'POST' },
  { path: '/adminapi/order/refund/:id', group: 'refund', key: 'order_refund_submit.manage', label: '确认自营订单主动退款', method: 'PUT' },
  { path: '/adminapi/supplier/order/refund/:id', group: 'refund', key: 'supplier_order_refund_submit.manage', label: '确认代管供应商订单主动退款', method: 'PUT' },
  { path: '/adminapi/order/refund/:id', group: 'refund', key: 'order_refund_form.view', label: '预览自营订单主动退款表单' },
  { path: '/adminapi/supplier/order/refund/:id', group: 'refund', key: 'supplier_order_refund_form.view', label: '预览供应商订单主动退款表单' },
  { path: '/adminapi/setting/poster_data/create', group: 'config', key: 'poster_images.manage', label: '维护分销海报备用图片' },
  { path: '/adminapi/setting/order_data/create', group: 'config', key: 'order_images.manage', label: '维护订单详情状态图片' },
  { path: '/adminapi/supplier/order/no_refund/:id', group: 'refund', key: 'supplier_order_refusal.manage', label: '平台拒绝供应商订单唯一待审申请' },
  { path: '/adminapi/supplier/order/distribution/:id', group: 'order', key: 'supplier_order_distribution.manage', label: '平台修订供应商手填运单' },
  { path: '/adminapi/order/distribution/:id', group: 'order', key: 'order_distribution.manage', label: '修订平台自营手填运单' },
  { path: '/adminapi/supplier/order/edit/:id', group: 'order', key: 'supplier_order_edit.manage', label: '代管供应商未付订单金额与赠分' },
  { path: '/adminapi/agent/get_level_form', group: 'distribution', key: 'agent_level_gift.manage', label: '赠送平台推广员更高分销等级' },
  { path: '/adminapi/agent/config/edit_basics', group: 'distribution', key: 'brokerage_rates.manage', label: '管理平台一二级返佣比例' },
  { path: '/adminapi/marketing/integral_config/edit_basics', group: 'config', key: 'integral_settings.manage', label: '管理积分抵扣设置' },
  { path: '/adminapi/setting/config/edit_basics', group: 'config', key: 'site_text.manage', label: '管理站点名称与备案号' },
  { path: '/adminapi/setting/config/create', group: 'config', key: 'config_creation.manage', label: '补建站点名称和备案号' },
  { path: '/adminapi/setting/config', group: 'config', key: 'config_definition.view', label: '查看站点展示字段目录' },
  { path: '/adminapi/setting/config/:id/edit', group: 'config', key: 'config_definition.manage', label: '管理站点展示字段顺序与可见性' },
  { path: '/adminapi/user/del_level/:id', group: 'user', key: 'user_level_remove.manage', label: '清除用户普通会员等级及经验', method: 'DELETE' },
  { path: '/adminapi/user/batch_process', group: 'user', key: 'user_batch.manage', label: '按明确名单批量处理平台用户' },
  { path: '/adminapi/user/user/syncUsers', group: 'user', key: 'wechat_user_sync.manage', label: '同步公众号用户', method: 'GET' },
  { path: '/adminapi/user/user/:id', group: 'user', key: 'user_removal.manage', label: '撤销未使用的平台建档用户', method: 'DELETE' },
  { path: '/adminapi/user/user/create', group: 'user', key: 'user_registration.manage', label: '建立平台普通用户档案' },
  { path: '/adminapi/marketing/coupon/user/grant', group: 'coupon', key: 'user_coupon_grant.manage', label: '向指定平台用户赠券' },
  { path: '/adminapi/user/save_give_level_time/:id', group: 'paid_membership', key: 'membership_duration.manage', label: '赠送付费会员时长' },
  { path: '/adminapi/order/no_refund/:id', group: 'refund', key: 'order_refusal.manage', label: '按平台自营订单拒绝唯一待审售后' },
  { path: '/adminapi/setting/system_out/interface/save/:id', group: 'external_api', key: 'external_catalog.manage', label: '维护外部接口文档和目录', method: 'POST' },
  { path: '/adminapi/setting/system_out/interface/edit_name', group: 'external_api', key: 'external_interface_name.manage', label: '修改平台外部接口显示名', method: 'PUT' },
  { path: '/adminapi/setting/system_out/set_up/:id', group: 'external_api', key: 'external_push.manage', label: '设置和验证对外账号推送接口', method: 'PUT' },
  { path: '/adminapi/setting/system_out/save', group: 'external_api', key: 'external_account.manage', label: '管理平台对外账号和轮换密钥' },
  { path: '/adminapi/product/label_cate/:id', group: 'label', key: 'product_label_detail.view', label: '查看平台商品标签分组详情', method: 'GET' },
  { path: '/adminapi/product/product/set_product/:id', group: 'product', key: 'product_sort.manage', label: '快捷修改平台自营商品排序', method: 'PUT' },
  { path: '/adminapi/product/category/set_category/:id', group: 'category', key: 'category_quick.manage', label: '快捷修改平台分类名称或排序', method: 'PUT' },
  { path: '/adminapi/diy/get_routine_code/:id', group: 'dise', key: 'diy_preview.manage', label: '生成可见装修页的小程序预览码', method: 'GET' },
  { path: '/adminapi/diy/set_default_data/:id', group: 'dise', key: 'diy_default.manage', label: '设置普通装修页的默认组件', method: 'GET' },
  { path: '/adminapi/diy/recovery/:id', group: 'dise', key: 'diy_restore.manage', label: '还原普通装修页的默认组件', method: 'GET' },
  { path: '/adminapi/diy/save/:id?', group: 'dise', key: 'diy_save.manage', label: '保存平台普通装修页面', method: 'POST' },
  { path: '/adminapi/diy/del/:id', group: 'dise', key: 'diy_delete.manage', label: '删除未启用的普通装修页面', method: 'DELETE' },
  { path: '/adminapi/diy/set_status/:id', group: 'dise', key: 'diy_home.manage', label: '切换平台装修首页', method: 'PUT' },
  { path: '/adminapi/diy/get_info/:id', group: 'dise', key: 'diy_draft.view', label: '读取普通装修页的文字与排版草稿' },
  { path: '/adminapi/setting/config/user/:type', group: 'config', key: 'user_settings.view', label: '查看注册、等级激活和付费会员设置' },
  { path: '/adminapi/setting/config/user/:type', group: 'config', key: 'user_settings.manage', label: '管理注册、等级激活和付费会员设置' },
  { path: '/adminapi/supplier/order/sheet_info', group: 'waybill', key: 'supplier_waybill_sender.view', label: '代查供应商默认发件资料' },
  { path: '/adminapi/supplier/order/express/temp', group: 'waybill', key: 'supplier_waybill_templates.view', label: '代查供应商电子面单模板' },
  { path: '/adminapi/order/sheet_info', group: 'waybill', key: 'waybill_sender.view', label: '查看平台面单默认发件资料' },
  { path: '/adminapi/order/express/temp', group: 'waybill', key: 'waybill_templates.view', label: '查询平台电子面单模板' },
  { path: '/adminapi/app/wechat_qrcode/save/:id', group: 'wechat_qrcode', key: 'wechat_channel_text.manage', label: '修改已有永久渠道码的名称和文字回复' },
  { path: '/adminapi/marketing/video/save/:id', group: 'activity', key: 'short_video_edit.manage', label: '修改平台短视频描述和排序' },
  { path: '/adminapi/marketing/video/take_down/:id', group: 'activity', key: 'short_video_takedown.manage', label: '强制下架平台视频' },
  { path: '/adminapi/marketing/video/del/:id', group: 'activity', key: 'short_video_delete.manage', label: '删除无关联的平台视频' },
  { path: '/adminapi/marketing/video/comment/get_reply/:id', group: 'activity', key: 'short_video_reply.manage', label: '查看和更新平台短视频管理员回复' },
  { path: '/adminapi/marketing/video/comment/fictitious/:video_id', group: 'activity', key: 'short_video_sample.manage', label: '发布带标识的平台短视频示例评论' },
  { path: '/adminapi/marketing/video/comment/:id', group: 'activity', key: 'short_video_moderate.manage', label: '删除无子回复的平台短视频评论' },
  { path: '/adminapi/user/user/extend_info/:id', group: 'user', key: 'user_profile_choices.manage', label: '修改用户自定义单选资料' },
  { path: '/adminapi/agent/stair/order', group: 'distribution', key: 'promoter_orders.view', label: '查看平台推广员下级付款订单' },
  { path: '/adminapi/app/wechat/kefu', group: 'service', key: 'service_directory.view', label: '查看平台客服人员' },
  { path: '/adminapi/supplier/supplier/login/:id', group: 'supplier_directory', key: 'supplier_login.manage', label: '打开供应商主账号独立登录入口', method: 'GET' },
  { path: '/adminapi/app/wechat/kefu/login/:id', group: 'service', key: 'service_login.view', label: '打开指定平台客服独立登录页' },
  { path: '/adminapi/app/wechat/kefu/record/:id', group: 'service', key: 'service_record.view', label: '查看平台客服接待记录' },
  { path: '/adminapi/app/wechat/kefu/chat_list', group: 'service', key: 'service_dialogue.view', label: '审阅平台客服脱敏对话' },
  { path: '/adminapi/app/wechat/kefu/:id', group: 'service', key: 'service_account_delete.manage', label: '软删除已停用且无接待记录的平台客服', method: 'DELETE' },
  { path: '/adminapi/app/wechat/kefu/add', group: 'service', key: 'service_account_create.manage', label: '为已核实用户新建平台客服账号' },
  { path: '/adminapi/app/wechat/kefu/create', group: 'service', key: 'service_profile.manage', label: '选择客服候选用户和修改客服展示昵称' },
  { path: '/adminapi/app/wechat/kefu/set_status/:id/:status', group: 'service', key: 'service_account_disable.manage', label: '停用未接待客户的离线平台客服账号' },
  { path: '/adminapi/marketing/video/set_recommend/:id/:recommend', group: 'activity', key: 'short_video_curate.manage', label: '管理平台短视频推荐和展示' },
  { path: '/adminapi/marketing/video/verify/:id/:verify', group: 'activity', key: 'short_video_review.manage', label: '审核平台未展示的独立短视频', method: 'GET' },
  { path: '/adminapi/marketing/video/index', group: 'activity', key: 'short_video.view', label: '查看平台公开短视频' },
  { path: '/adminapi/marketing/video/comment', group: 'activity', key: 'short_video_comment.view', label: '查看平台公开短视频评论' },
  { path: '/adminapi/agent/spread', group: 'distribution', key: 'promoter_parent.manage', label: '修改平台用户上级推广人', method: 'PUT' },
  { path: '/adminapi/agent/stair/delete_spread/:uid', group: 'distribution', key: 'promoter_unlink.manage', label: '清除平台用户上级推广人', method: 'PUT' },
  { path: '/adminapi/agent/stair/delete_system_spread/:uid', group: 'distribution', key: 'promoter_revoke.manage', label: '取消未开展推广的指定推广员资格', method: 'PUT' },
  { path: '/adminapi/agent/look_code', group: 'distribution', key: 'promoter_code.view', label: '查看平台推广员已发布的渠道推广码' },
  { path: '/adminapi/agent/index', group: 'distribution', key: 'promoter_directory.view', label: '查看平台推广员及当前下级' },
  { path: '/adminapi/supplier/order/express/:id', group: 'order', key: 'supplier_order_tracking.view', label: '查看供应商订单运单' },
  { path: '/adminapi/order/express/:id', group: 'order', key: 'order_tracking.view', label: '查看平台自营订单运单' },
  { path: '/adminapi/work/welcome/:id', group: 'enterprise_wechat', key: 'work_welcome_detail.view', label: '读取当前企业的欢迎语内容与附件', method: 'GET' },
  { path: '/adminapi/work/group_template_chat', group: 'enterprise_wechat', key: 'work_chat_template_create.manage', label: '创建客户群群发任务', method: 'POST' },
  { path: '/adminapi/work/channel/code', group: 'enterprise_wechat', key: 'work_channel_create.manage', label: '创建企业渠道码', method: 'POST' },
  { path: '/adminapi/work/group_template/sendMessage', group: 'enterprise_wechat', key: 'work_group_reminder.manage', label: '提醒员工完成企业群发', method: 'POST' },
  { path: '/adminapi/work/group_template_chat/:id', group: 'enterprise_wechat', key: 'work_chat_template_delete.manage', label: '删除未发送客户群群发模板', method: 'DELETE' },
  { path: '/adminapi/work/channel/code/:id', group: 'enterprise_wechat', key: 'work_history.view', label: '查看企微历史详情' },
  { path: '/adminapi/work/channel/cate/create', group: 'enterprise_wechat', key: 'work_channel_category.manage', label: '维护本地企微渠道分类' },
  { path: '/adminapi/setting/group/:id', group: 'config', key: 'group_removal.manage', label: '撤销新建的空运营图片组', method: 'DELETE' },
  { path: '/adminapi/setting/group/:id/edit', group: 'config', key: 'group_metadata.manage', label: '编辑平台数据组名称和简介' },
  { path: '/adminapi/setting/group/create', group: 'config', key: 'group_creation.manage', label: '创建缺失的运营图片组定义' },
  { path: '/adminapi/setting/group', group: 'config', key: 'group_definition.view', label: '查看数据组定义' },
  { path: '/adminapi/app/routine', group: 'notification', key: 'routine_template.view', label: '查看小程序订阅模板' },
  { path: '/adminapi/app/wechat/template', group: 'notification', key: 'wechat_template.view', label: '查看公众号消息模板' },
  { path: '/adminapi/order/distribution_info', group: 'order', key: 'order_picking_sheet.view', label: '查看平台自营配货单' },
  { path: '/adminapi/supplier/order/distribution_info', group: 'order', key: 'supplier_picking_sheet.view', label: '查看供应商配货单' },
  { path: '/adminapi/export/userAgent', group: 'distribution', key: 'promoter_directory.export', label: '导出平台推广员名册' },
  { path: '/adminapi/export/memberCard/:id', group: 'paid_membership', key: 'membership_card.export', label: '首次导出新制会员卡密' },
  { path: '/adminapi/export/storeProductCardTemplate', group: 'product', key: 'product_card_template.view', label: '下载商品卡密空白模板' },
  { path: '/adminapi/export/storeProduct', group: 'product', key: 'product.export', label: '导出商品' },
  { path: '/adminapi/export/wechatUser', group: 'user', key: 'wechat_user.export', label: '导出微信用户关注记录' },
  { path: '/adminapi/export/storeMerchant', group: 'store', key: 'pickup_store.export', label: '导出提货点' },
  { path: '/adminapi/export/expressList', group: 'express', key: 'express.export', label: '导出快递公司' },
  { path: '/adminapi/export/systemFormDataExport/:id', group: 'config', key: 'system_form.export', label: '导出脱敏答卷' },
  { path: deliveryExportTemplate, group: 'order', key: 'order_delivery.export', label: '导出平台批量快递发货记录' },
  { path: '/adminapi/export/storeOrder', group: 'order', key: 'order.export', label: '导出选中自营订单' },
  { path: '/adminapi/export/divisionOrderExport', group: 'division', key: 'division.export', label: '导出事业部订单' },
  { path: '/adminapi/export/storeSeckill', group: 'activity', key: 'seckill_export.view', label: '导出秒杀商品' },
  { path: '/adminapi/export/storeBargain', group: 'activity', key: 'bargain_export.view', label: '导出砍价商品' },
  { path: '/adminapi/export/storeIntegralOrder', group: 'order', key: 'integral_order_export.view', label: '导出积分订单' },
  { path: '/adminapi/finance/recharge/:id', group: 'recharge_order', key: 'recharge_order.delete', label: '删除获批未付充值单', method: 'DELETE' },
  { path: '/adminapi/export/userRecharge', group: 'recharge_order', key: 'recharge_order.export', label: '导出充值订单' },
  { path: '/adminapi/export/userCommission', group: 'commission', key: 'commission.export', label: '导出佣金记录' },
  { path: '/adminapi/export/invoiceExport', group: 'invoice', key: 'invoice.export', label: '导出发票' },
] as const;

/**
 * HTTP entries only. The original API menu resolver must retain its own
 * interpretation of numeric grants, even when an old URL becomes executable.
 */
const reads = new Map([
  ['/adminapi/order/expr/temp', 'waybill_templates.view'],
  ['/adminapi/supplier/order/expr/temp', 'supplier_waybill_templates.view'],
  ['/adminapi/setting/config/image', 'config.view'],
  ['/adminapi/agent/stair/order/statistics', 'promoter_orders.view'],
  ['/adminapi/marketing/video/info/:id', 'short_video.view'],
  ['/adminapi/marketing/video/comment/reply/:id', 'short_video_comment.view'],
  ['/adminapi/agent/look_h5_code', 'promoter_code.view'],
  ['/adminapi/agent/look_xcx_code', 'promoter_code.view'],
  ['/adminapi/agent/index', 'promoter_directory.view'],
  ['/adminapi/agent/statistics', 'promoter_directory.view'],
  ['/adminapi/agent/stair', 'promoter_directory.view'],
  ['/adminapi/agent/stair/statistics', 'promoter_directory.view'],
  ['/adminapi/user/spread_list/:id', 'promoter_directory.view'],
  ['/adminapi/order/express/:id', 'order_tracking.view'],
  ['/adminapi/diy/get_category', 'dise.author_selection_view'],
  ['/adminapi/diy/get_product', 'dise.author_selection_view'],
  ['/adminapi/diy/get_by_category', 'dise.author_selection_view'],
  ['/adminapi/diy/newcomer_list', 'dise.author_selection_view'],
  ['/adminapi/diy/get_list', 'dise.view'],
  ['/adminapi/diy/get_info/:id', 'diy_draft.view'],
  ['/adminapi/work/channel/code/:id', 'work_history.view'],
  ['/adminapi/work/group_chat/statistics', 'work_history.view'],
  ['/adminapi/work/group_chat/statisticsList', 'work_history.view'],
  ['/adminapi/work/group_chat_auth/:id', 'work_history.view'],
  ['/adminapi/work/group_template/memberList/:id', 'work_history.view'],
  ['/adminapi/work/group_template/clientList/:id', 'work_history.view'],
  ['/adminapi/work/group_template_chat/groupChatOwnerList/:id', 'work_history.view'],
  ['/adminapi/work/group_template_chat/groupChatList/:id', 'work_history.view'],
  ['/adminapi/work/group_template/:id', 'work_history.view'],
  ['/adminapi/work/group_template_chat/getOwnerChatList', 'work_history.view'],
  ['/adminapi/work/group_template_chat/:id', 'work_history.view'],
  ['/adminapi/work/moment_list', 'work_history.view'],
  ['/adminapi/setting/group_all', 'group_definition.view'],
  ['/adminapi/setting/group/:id', 'group_definition.view'],
  ['/adminapi/user/edit_other/:id', 'user.manage'],
  ['/adminapi/app/wechat_qrcode/info/:id', 'wechat_qrcode.manage'],
  ['/adminapi/app/routine/create', 'notification.manage'],
  ['/adminapi/app/wechat/template/create', 'notification.manage'],
  ['/adminapi/app/routine/:id', 'routine_template.view'],
  ['/adminapi/app/wechat/template/:id', 'wechat_template.view'],
  ['/adminapi/marketing/integral/category/create', 'integral_category.manage'],
  ['/adminapi/marketing/coupon/issue/:id', 'coupon_template_issue.manage'],
  ['/adminapi/erp/config', 'config.view'],
  ['/adminapi/copyright', 'config.view'],
  ...legacyDirectActions.filter(row => !('method' in row)).map(row => [row.path, row.key] as const),
  ['/adminapi/system/backup/read', 'database_catalog.view'],
  ['/adminapi/user/member_scan', 'paid_membership.view'],
  ['/adminapi/city', 'config.view'],
  ['/adminapi/product/product/get_temp_keys', 'attachment.manage'],
  ['/adminapi/file/get/way_data', 'attachment.view'],
  ['/adminapi/file/file/move', 'attachment.manage'],
  ['/adminapi/order/writeoff/records/:id', 'order.view'],
  ['/adminapi/order/writeOff/cartInfo', 'order.manage'],
  ['/adminapi/setting/notification/index', 'notification.view'],
  ['/adminapi/setting/notification/info', 'notification.view'],
  ['/adminapi/order/express_list', 'order.view'],
  ['/adminapi/supplier/order/invoice/chart', 'invoice.view'],
  ['/adminapi/supplier/order/invoice/list', 'invoice.view'],
  ['/adminapi/supplier/order/invoice_order_info/:id', 'invoice.view'],
  ['/adminapi/supplier/refund/list', 'refund.view'],
  ['/adminapi/supplier/refund/detail/:id', 'refund.view'],
  ['/adminapi/setting/config/storage', 'attachment.view'],
  ['/adminapi/setting/config/storage/config', 'attachment.view'],
  ['/adminapi/app/wechat/code_reply/:id', 'wechat_content.view'],
  ['/adminapi/app/wechat/card', 'wechat_member_card.view'],
  ['/adminapi/app/wechat/news', 'wechat_content.view'],
  ['/adminapi/app/wechat/news/:id', 'wechat_content.view'],
  ['/adminapi/diy/get_member', 'user_center_design.view'],
  ['/adminapi/diy/get_suspended_window', 'fab_settings.view'],
  ['/adminapi/setting/system_out/index', 'external_api.view'],
  ['/adminapi/setting/system_out/info/:id', 'external_api.view'],
  ['/adminapi/setting/system_out/interface/list', 'external_api.view'],
  ['/adminapi/setting/system_out/interface/info/:id', 'external_api.view'],
  ['/adminapi/store/store', 'store.view'],
  ['/adminapi/store/store/get_info/:id', 'store.view'],
  ['/adminapi/store/store/address', 'store.manage'],
  ['/adminapi/app/feedback', 'feedback.view'],
  ['/adminapi/user/user', 'user.view'],
  ['/adminapi/product/product/check_activity/:id', 'product.manage'],
  ['/adminapi/user/user/type_header', 'user.view'],
  ['/adminapi/user/give_level_time/:id', 'membership_duration.manage'],
  ['/adminapi/user/user/create', 'user_registration.manage'],
  ['/adminapi/user/give_level/:id', 'user.manage'],
  ['/adminapi/user/user/:id', 'user.view'],
  ['/adminapi/user/one_info/:id', 'user.view'],
  ['/adminapi/user/label/:uid', 'user.view'],
  ['/adminapi/user/visit_list/:id', 'user.view'],
  ['/adminapi/order/info/:id', 'order.view'],
  ['/adminapi/order/split_order/:id', 'order.view'],
  ['/adminapi/order/split_cart_info/:id', 'order.view'],
  ['/adminapi/user/member_batch/index', 'paid_membership.view'],
  ['/adminapi/user/member_card/index/:card_batch_id', 'paid_membership.view'],
  ['/adminapi/user/member/record', 'paid_membership.view'],
  ['/adminapi/order/delivery_order/list', 'city_delivery_record.view'],
  ['/adminapi/order/delivery_order/info/:id', 'city_delivery_record.view'],
  ['/adminapi/product/user_label', 'product.view'],
  ['/adminapi/export/storeCombination', 'combination_export.view'],
  ['/adminapi/supplier/extract/transfer/:id', 'supplier_extract.manage'],
  ['/adminapi/marketing/coupon/grant', 'coupon.view'],
  ['/adminapi/marketing/coupon/copy/:id', 'coupon.view'],
  ['/adminapi/marketing/coupon/released/issue_log/:id', 'coupon_record.view'],
  ['/adminapi/marketing/coupon/user', 'coupon_record.view'],
  ['/adminapi/finance/extract/remark/:id', 'extract.manage'],
  ['/adminapi/finance/extract', 'extract.view'],
  ['/adminapi/supplier/order/express_list', 'order.view'],
  ['/adminapi/supplier/order/split_cart_info/:id', 'order.view'],
  ['/adminapi/supplier/order/list', 'order.view'],
  ['/adminapi/supplier/order/info/:id', 'order.view'],
  ['/adminapi/supplier/order/status/:id', 'order.view'],
  ['/adminapi/supplier/order/split_order/:id', 'order.view'],
  ['/adminapi/supplier/home/header', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/order', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/order_channel', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/order_type', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/home/supplier', 'supplier_order_statistics.view'],
  ['/adminapi/supplier/flowing_water/fund_record', 'supplier_bill.view'],
  ['/adminapi/supplier/flowing_water/fund_record_info', 'supplier_bill.view'],
  ['/adminapi/export/supplierWaterRecord', 'supplier_bill.view'],
  ['/adminapi/supplier/flowing_water/list', 'supplier_capital.view'],
  ['/adminapi/export/supplierWaterExport', 'supplier_capital.view'],
  ['/adminapi/order/invoice/chart', 'invoice.view'],
  ['/adminapi/order/invoice/list', 'invoice.view'],
  ['/adminapi/order/invoice_order_info/:id', 'invoice.view'],
  ['/adminapi/finance/recharge', 'recharge_order.view'],
  ['/adminapi/finance/recharge/user_recharge', 'recharge_order.view'],
  ['/adminapi/finance/finance/commission_list', 'commission.view'],
  ['/adminapi/finance/finance/user_info/:id', 'commission.view'],
  ['/adminapi/finance/finance/extract_list/:id', 'commission.view'],
  ['/adminapi/finance/flow/get_list', 'capital_flow.view'],
  ['/adminapi/marketing/integral', 'integral_log.view'],
  ['/adminapi/marketing/integral/statistics', 'integral_log.view'],
  ['/adminapi/marketing/integral/order/list', 'order.view'],
  ['/adminapi/marketing/integral/order/chart', 'order.view'],
]);
const writes = new Map<string, readonly [string, string]>([
  ['/adminapi/product/product/thorough/:id', ['DELETE', 'product_purge.manage']],
  ['/adminapi/order/delivery_order/cancel/:id', ['POST', 'city_delivery_cancel.manage']],
  ['/adminapi/order/delivery_order/:id', ['DELETE', 'city_delivery_archive.manage']],
  ['/adminapi/order/shipment_cancel_order/:id', ['POST', 'shipment_cancel.manage']],
  ['/adminapi/order/price', ['POST', 'shipment_quote.view']],
  ['/adminapi/order/pay_offline/:id', ['POST', 'order_offline.manage']],
  ['/adminapi/supplier/order/pay_offline/:id', ['POST', 'supplier_order_offline.manage']],
  ['/adminapi/order/take/:id', ['PUT', 'order_take.manage']],
  ['/adminapi/supplier/order/take/:id', ['PUT', 'supplier_order_take.manage']],
  ['/adminapi/order/del/:id', ['DELETE', 'order_delete.manage']],
  ['/adminapi/order/hand/batch_delivery', ['GET', 'manual_dispatch.manage']],
  ['/adminapi/supplier/order/hand/batch_delivery', ['GET', 'supplier_manual_dispatch.manage']],
  ['/adminapi/order/other/batch_delivery', ['POST', 'order_batch_dispatch.manage']],
  ['/adminapi/order/write/form/:id', ['POST', 'card_writeoff.manage']],
  ['/adminapi/order/write', ['POST', 'order_scan.manage']],
  ['/adminapi/supplier/order/write', ['POST', 'supplier_order_scan.manage']],
  ['/adminapi/order/dels', ['POST', 'order_delete.manage']],
  ['/adminapi/order/batch/del_orders', ['POST', 'order_delete.manage']],
  ['/adminapi/supplier/order/del/:id', ['DELETE', 'supplier_order_delete.manage']],
  ['/adminapi/supplier/order/dels', ['POST', 'supplier_order_delete.manage']],
  ['/adminapi/app/wechat/kefu', ['POST', 'service_account_create.manage']],
  // Preserve the authenticated 410 retirement path on POST.
  ['/adminapi/refund/refund/:id', ['POST', 'refund.manage']],
  ['/adminapi/supplier/order/no_refund/:id', ['PUT', 'supplier_order_refusal.manage']],
  ['/adminapi/supplier/order/distribution/:id', ['PUT', 'supplier_order_distribution.manage']],
  ['/adminapi/order/distribution/:id', ['PUT', 'order_distribution.manage']],
  ['/adminapi/setting/system_out/interface/save/:id', ['POST', 'external_catalog.manage']],
  ['/adminapi/setting/system_out/interface/del/:id', ['DELETE', 'external_catalog.manage']],
  ['/adminapi/setting/system_out/interface/edit_name', ['PUT', 'external_interface_name.manage']],
  ['/adminapi/setting/system_out/set_up/:id', ['PUT', 'external_push.manage']],
  ['/adminapi/setting/system_out/text_out_url', ['POST', 'external_push.manage']],
  ['/adminapi/setting/system_out/save', ['POST', 'external_account.manage']],
  ['/adminapi/setting/system_out/update/:id', ['POST', 'external_account.manage']],
  ['/adminapi/setting/system_out/delete/:id', ['DELETE', 'external_account.manage']],
  ['/adminapi/product/product/set_product/:id', ['PUT', 'product_sort.manage']],
  ['/adminapi/product/category/set_category/:id', ['PUT', 'category_quick.manage']],
  ['/adminapi/file/online/upload', ['POST', 'attachment_remote.manage']],
  ['/adminapi/diy/get_routine_code/:id', ['GET', 'diy_preview.manage']],
  ['/adminapi/diy/set_default_data/:id', ['GET', 'diy_default.manage']],
  ['/adminapi/diy/recovery/:id', ['GET', 'diy_restore.manage']],
  ['/adminapi/diy/del/:id', ['DELETE', 'diy_delete.manage']],
  ['/adminapi/diy/set_status/:id', ['PUT', 'diy_home.manage']],
  ['/adminapi/diy/update/name/:id', ['POST', 'dise.manage']],
  ['/adminapi/user/user/extend_info/:id', ['POST', 'user_profile_choices.manage']],
  ['/adminapi/user/save_give_level_time/:id', ['PUT', 'membership_duration.manage']],
  ['/adminapi/user/user', ['POST', 'user_registration.manage']],
  ['/adminapi/user/user/save', ['POST', 'user_registration.manage']],
  ['/adminapi/user/batch_process', ['POST', 'user_batch.manage']],
  ['/adminapi/user/save_give_level/:id', ['PUT', 'user.manage']],
  ['/adminapi/user/user/:id', ['PUT', 'user.manage']],
  ['/adminapi/serve/captcha', ['POST', 'serve_captcha.manage']],
  ['/adminapi/serve/checkCode', ['POST', 'serve_code_check.manage']],
  ['/adminapi/serve/register', ['POST', 'serve_register.manage']],
  ['/adminapi/app/wechat/push', ['POST', 'wechat_push.manage']],
  ['/adminapi/serve/modify', ['POST', 'serve_password.manage']],
  ['/adminapi/serve/update_phone', ['POST', 'serve_phone.manage']],
  ['/adminapi/notify/sms/pay_code', ['POST', 'sms_pay_code.manage']],
  ['/adminapi/serve/pay_meal', ['POST', 'serve_meal_code.manage']],
  ['/adminapi/serve/login', ['POST', 'serve_login.manage']],
  ['/adminapi/notify/sms/register', ['POST', 'sms_register.manage']],
  ['/adminapi/notify/sms/config', ['POST', 'sms_connect.manage']],
  ['/adminapi/notify/sms/captcha', ['POST', 'sms_captcha.manage']],
  ['/adminapi/notify/sms/temp', ['POST', 'sms_template_apply.manage']],
  ['/adminapi/serve/opn_express', ['POST', 'serve_express_open.manage']],
  ['/adminapi/serve/sms/sign', ['PUT', 'serve_sms_sign.manage']],
  ['/adminapi/serve/sms/apply', ['POST', 'serve_sms_apply.manage']],
  ['/adminapi/setting/notification/save', ['POST', 'notification.manage']],
  ['/adminapi/app/routine/download', ['POST', 'routine_package_download.manage']],
  ['/adminapi/app/routine/:id', ['PUT', 'notification.manage']],
  ['/adminapi/app/wechat/template/:id', ['PUT', 'notification.manage']],
  ['/adminapi/app/routine', ['POST', 'notification.manage']],
  ['/adminapi/app/wechat/template', ['POST', 'notification.manage']],
  ['/adminapi/app/wechat_qrcode/del/:id', ['DELETE', 'wechat_qrcode.manage']],
  ['/adminapi/app/wechat/card', ['POST', 'wechat_member_card.manage']],
  ['/adminapi/app/wechat/news', ['POST', 'wechat_content.manage']],
  ['/adminapi/app/wechat/news/:id', ['DELETE', 'wechat_content.manage']],
  ['/adminapi/user/member_agreement/save/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/setting/shipping_templates/save/:id', ['POST', 'shipping.manage']],
  ['/adminapi/setting/shipping_templates/del/:id', ['DELETE', 'shipping.manage']],
  ['/adminapi/agent/promoter/apply/del/:id', ['DELETE', 'distribution.manage']],
  ['/adminapi/product/crawl', ['POST', 'product_collect.manage']],
  ['/adminapi/product/crawl/save', ['POST', 'product_collect_save.manage']],
  ['/adminapi/product/copy', ['POST', 'product_collect.manage']],
  ['/adminapi/product/import_erp_product', ['POST', 'product_erp_import.manage']],
  ['/adminapi/product/product/import_card/file', ['POST', 'product_card_import.manage']],
  ['/adminapi/store/store/reset_admin/:id', ['POST', 'store_account.manage']],
  ['/adminapi/store/store/:id', ['POST', 'store.manage']],
  ['/adminapi/store/store/del/:id', ['DELETE', 'store.manage']],
  ['/adminapi/user/user_level/set_value/:id', ['PUT', 'level_field.manage']],
  ['/adminapi/user/del_level/:id', ['DELETE', 'user_level_remove.manage']],
  ['/adminapi/user/set_group', ['POST', 'user.manage']],
  ['/adminapi/user/set_label', ['POST', 'user.manage']],
  ['/adminapi/user/save_set_group', ['PUT', 'user.manage']],
  ['/adminapi/user/save_set_label', ['PUT', 'user.manage']],
  ['/adminapi/user/label/:uid', ['POST', 'user.manage']],
  ['/adminapi/diy/member_save', ['POST', 'user_center_design.manage']],
  ['/adminapi/diy/save_suspended_window', ['POST', 'fab_settings.manage']],
  ['/adminapi/diy/save_product_detail', ['POST', 'product_detail_design.manage']],
  ['/adminapi/diy/save_product_category', ['POST', 'product_category_style.manage']],
  ['/adminapi/user/member_card/set_status', ['GET', 'paid_membership.manage']],
  ['/adminapi/user/member_batch/set_value/:id', ['GET', 'paid_membership.manage']],
  ['/adminapi/user/member_ship/set_ship_status', ['GET', 'paid_membership.manage']],
  ['/adminapi/user/member_right/save/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/user/member/save/content/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/user/member_batch/save/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/user/member_ship/save/:id', ['POST', 'paid_membership.manage']],
  ['/adminapi/user/member_ship/delete/:id', ['DELETE', 'paid_membership.manage']],
  ['/adminapi/marketing/activity_frame/save/:id', ['POST', 'activity_frame.manage']],
  ['/adminapi/marketing/activity_frame/del/:id', ['DELETE', 'activity_frame.manage']],
  ['/adminapi/marketing/activity_background/save/:id', ['POST', 'activity_background.manage']],
  ['/adminapi/marketing/activity_background/del/:id', ['DELETE', 'activity_background.manage']],
  ['/adminapi/marketing/coupon/save_coupon', ['POST', 'coupon.manage']],
  ['/adminapi/marketing/coupon/released/status/:id', ['PUT', 'coupon.manage']],
  ['/adminapi/marketing/coupon/released/:id', ['DELETE', 'coupon.manage']],
  ['/adminapi/marketing/coupon/save', ['POST', 'coupon_template.manage']],
  ['/adminapi/marketing/coupon/user/grant', ['POST', 'user_coupon_grant.manage']],
  ['/adminapi/marketing/coupon/status/:id', ['PUT', 'coupon_template.manage']],
  ['/adminapi/marketing/coupon/del/:id', ['DELETE', 'coupon_template.manage']],
  ['/adminapi/marketing/coupon/issue/:id', ['POST', 'coupon_template_issue.manage']],
  ['/adminapi/product/product/product_show', ['PUT', 'product.manage']],
  ['/adminapi/product/product/product_unshow', ['PUT', 'product.manage']],
  ['/adminapi/product/product/setDeliveryType', ['PUT', 'product.manage']],
  ['/adminapi/finance/extract/remark/:id', ['PUT', 'extract.manage']],
  ['/adminapi/work/client/count', ['POST', 'work_history.view']],
  ['/adminapi/work/channel/code/bactch/cate', ['POST', 'enterprise_wechat.manage']],
  ['/adminapi/finance/extract/refuse/:id', ['PUT', 'extract.manage']],
  ['/adminapi/finance/extract/adopt/:id', ['PUT', 'extract.manage']],
  ['/adminapi/order/open/refund/:id', ['POST', 'order_item_refund.manage']],
  ['/adminapi/refund/remark/:id', ['PUT', 'refund.manage']],
  ['/adminapi/supplier/refund/remark/:id', ['PUT', 'refund.manage']],
  ['/adminapi/supplier/order/remark/:id', ['PUT', 'order.manage']],
  ['/adminapi/supplier/flowing_water/mark/:id', ['PUT', 'supplier_capital.manage']],
  ['/adminapi/supplier/order/update/:id', ['PUT', 'supplier_order_edit.manage']],
  ['/adminapi/setting/config', ['POST', 'config_creation.manage']],
  ['/adminapi/setting/config/upload', ['POST', 'config_image_upload.manage']],
  ['/adminapi/setting/config/storage/status/:id', ['PUT', 'storage_status.manage']],
  ['/adminapi/setting/config/storage/domain/:id', ['POST', 'storage_domain.manage']],
  ['/adminapi/setting/config/storage/:id', ['DELETE', 'storage_delete.manage']],
  ['/adminapi/setting/city/save', ['POST', 'city_definition.manage']],
  ['/adminapi/setting/group/:id', ['PUT', 'group_metadata.manage']],
  ['/adminapi/setting/group', ['POST', 'group_creation.manage']],
  ['/adminapi/agent/spread', ['PUT', 'promoter_parent.manage']],
  ['/adminapi/agent/stair/delete_spread/:uid', ['PUT', 'promoter_unlink.manage']],
  ['/adminapi/agent/stair/delete_system_spread/:uid', ['PUT', 'promoter_revoke.manage']],
  ['/adminapi/marketing/video/comment/reply/:id', ['POST', 'short_video_reply.manage']],
  ['/adminapi/agent/give_level', ['POST', 'agent_level_gift.manage']],
  ['/adminapi/serve/sms_config/save_basics', ['POST', 'sms_reminders.manage']],
  ['/adminapi/agent/config/save_basics', ['POST', 'brokerage_rates.manage']],
  ['/adminapi/marketing/integral_config/save_basics', ['POST', 'integral_settings.manage']],
  ['/adminapi/marketing/point_record/remark/:id', ['POST', 'point_record_remark.manage']],
  ['/adminapi/marketing/integral/batch', ['POST', 'integral_batch.manage']],
  ['/adminapi/supplier/order/invoice/set/:id', ['POST', 'supplier_invoice.manage']],
  ['/adminapi/order/invoice/set/:id', ['POST', 'invoice.manage']],
  ['/adminapi/finance/flow/set_mark/:id', ['POST', 'capital_flow.manage']],
]);

/** undefined means outside these routes. null explicitly denies a wrong verb or ID. */
export function legacyReportPermission(method: string, path: string): string | null | undefined {
  if (/^\/adminapi\/user\/user_level\/(?:task|set_task|create_task|save_task|delete_task)/u.test(path)) {
    const verb = method.toUpperCase(), tail = path.slice('/adminapi/user/user_level/'.length);
    const parts = tail.split('/');
    if (parts.slice(1).some(x => /^\d+$/u.test(x) && Number(x) > 2147483647)) return null;
    if (['GET','HEAD'].includes(verb) && /^(?:task\/(?:[1-9]\d{0,9}|:level_id)|create_task)$/u.test(tail)) return 'level_task.view';
    if ((verb === 'POST' && tail === 'save_task') ||
        (verb === 'DELETE' && /^delete_task\/(?:[1-9]\d{0,9}|:id)$/u.test(tail)) ||
        (verb === 'PUT' && /^(?:set_task\/(?:[1-9]\d{0,9}|:id)|set_task_show\/(?:[1-9]\d{0,9}|:id)\/(?:[01]|:is_show)|set_task_must\/(?:[1-9]\d{0,9}|:id)\/(?:[01]|:is_must))$/u.test(tail)))
      return 'level_task.manage';
    return null;
  }
  const correction = /^\/adminapi\/finance\/extract\/([^/]+)(\/edit)?$/u.exec(path);
  if (correction) {
    const [, id, edit] = correction;
    const valid = id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid && (edit ? ['GET', 'HEAD'].includes(method.toUpperCase()) : method.toUpperCase() === 'PUT')
      ? 'extract_correction.manage' : null;
  }
  if (path.startsWith('/adminapi/agent/promoter/mode/'))
    return /^\/adminapi\/agent\/promoter\/mode\/(?:[123]|:type)$/u.test(path) && ['GET','HEAD'].includes(method.toUpperCase())
      ? 'promoter_mode.view' : null;
  if (path==='/adminapi/work/group_template_chat' && method.toUpperCase()==='POST') return 'work_chat_template_create.manage';
  if (path==='/adminapi/work/channel/code' && method.toUpperCase()==='POST') return 'work_channel_create.manage';
  if (path==='/adminapi/work/group_template/sendMessage') return method.toUpperCase()==='POST' ? 'work_group_reminder.manage' : null;
  // The directory manager can request local removal. Deletion additionally
  // requires explicit history and delete grants inside the write transaction.
  if (path.startsWith('/adminapi/work/group_template_chat/') && method.toUpperCase()==='DELETE') {
    const id=path.slice('/adminapi/work/group_template_chat/'.length);
    return id===':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id)<=2147483647) ? 'enterprise_wechat.manage' : null;
  }
  const storage = '/adminapi/setting/config/storage/';
  if (method.toUpperCase()==='POST' && path===storage+'config') return 'storage_profile.manage';
  if (path.startsWith(storage+'synch/')) {
    const suffix=path.slice((storage+'synch/').length);
    return method.toUpperCase()==='PUT' && (suffix===':type' || /^[234]$/u.test(suffix)) ? 'storage_sync.manage' : null;
  }
  if (path.startsWith(storage+'save_type/'))
    return method.toUpperCase()==='GET' && [storage+'save_type/1',storage+'save_type/:type'].includes(path)
      ? 'storage_type.manage' : null;
  if (path.startsWith(storage+'form/')) {
    const suffix=path.slice((storage+'form/').length);
    return ['GET','HEAD'].includes(method.toUpperCase()) && (suffix===':type' || /^[234]$/u.test(suffix))
      ? 'storage_profile.manage' : null;
  }
  if (path.startsWith(storage + 'create/')) {
    const suffix = path.slice((storage + 'create/').length);
    return ['GET','HEAD'].includes(method.toUpperCase()) && (suffix === ':type' || /^[234]$/u.test(suffix))
      ? 'storage_create.manage' : null;
  }
  if (method.toUpperCase() === 'POST' && path.startsWith(storage) && !path.slice(storage.length).includes('/')) {
    const suffix = path.slice(storage.length);
    return suffix === ':type' || /^[234]$/u.test(suffix) ? 'storage_create.manage' : null;
  }
  if (path === '/adminapi/live/room/add') return method.toUpperCase() === 'POST' ? 'live_room_create.manage' : null;
  if (path === '/adminapi/live/goods/add') return method.toUpperCase() === 'POST' ? 'live_goods_publish.manage' : null;
  if (path === '/adminapi/live/goods/create') return method.toUpperCase() === 'POST' ? 'live_goods_author.manage' : null;
  if (path === '/adminapi/live/room/add_goods') return method.toUpperCase() === 'POST' ? 'live_room_goods.manage' : null;
  if (path.startsWith('/adminapi/live/goods/del/')) {
    const id = path.slice('/adminapi/live/goods/del/'.length);
    return method.toUpperCase() === 'DELETE' && (id === ':id' || (/^[1-9]\d{0,9}$/.test(id) && Number(id)<=2147483647))
      ? 'live_goods_delete.manage' : null;
  }
  if (path.startsWith('/adminapi/live/goods/audit/') || path.startsWith('/adminapi/live/goods/resestAudit/')) {
    const id = path.split('/')[5];
    return method.toUpperCase() === 'GET' && path.split('/').length === 6 &&
      (id === ':id' || (/^[1-9]\d{0,9}$/.test(id) && Number(id) <= 2147483647)) ? 'live_goods_review.manage' : null;
  }
  if (path.startsWith('/adminapi/export/memberCard/') && method.toUpperCase() !== 'GET') return null;
  const recharge = /^\/adminapi\/finance\/recharge\/(:id|[1-9]\d{0,9})(\/refund_edit)?$/u.exec(path);
  if (recharge && !recharge[2] && method.toUpperCase()==='DELETE')
    return recharge[1]===':id' || Number(recharge[1])<=2147483647 ? 'recharge_order.delete' : null;
  if (recharge) return (recharge[1] === ':id' || Number(recharge[1]) <= 2147483647)
    && method.toUpperCase() === (recharge[2] ? 'GET' : 'PUT') ? 'recharge_order.refund' : null;
  if (path === '/adminapi/system/backup/backup') return method.toUpperCase() === 'PUT' ? 'database_backup_create.manage' : null;
  if (path === '/adminapi/system/backup/import') return method.toUpperCase() === 'POST' ? 'database_backup_import.manage' : null;
  if (path === '/adminapi/system/backup/optimize') return method.toUpperCase() === 'PUT' ? 'database_optimize.manage' : null;
  if (path === '/adminapi/system/backup/repair') return method.toUpperCase() === 'PUT' ? 'database_repair.manage' : null;
  if (path === '/adminapi/system/backup/del_file') return method.toUpperCase() === 'DELETE' ? 'database_backup_erase.manage' : null;
  if (path === '/adminapi/backup/download') return method.toUpperCase() === 'GET' ? 'database_backup_download.manage' : null;
  if (path === '/adminapi/user/user/syncUsers') return method.toUpperCase() === 'GET' ? 'wechat_user_sync.manage' : null;
  if (path === '/adminapi/app/routine/syncSubscribe') return method.toUpperCase() === 'GET' ? 'routine_template_sync.manage' : null;
  if (path === '/adminapi/app/wechat/syncSubscribe') return method.toUpperCase() === 'GET' ? 'wechat_template_sync.manage' : null;
  if (path === '/adminapi/setting/city/clean_cache') return method.toUpperCase() === 'GET' ? 'city_cache.manage' : null;
  if (path === '/adminapi/system/replace_site_url') return method.toUpperCase() === 'POST' ? 'upload_origin.manage' : null;
  if(path.startsWith('/adminapi/queue/stop/wrong_queue/')){
    const id=path.slice('/adminapi/queue/stop/wrong_queue/'.length);
    return method.toUpperCase()==='GET' && (id===':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id)<=2147483647))
      ? 'queue_stop.manage' : null;
  }
  if(path.startsWith('/adminapi/queue/again/do_queue/')){
    const tail=path.slice('/adminapi/queue/again/do_queue/'.length);
    const match=/^([1-9]\d{0,9})\/(?:7|8|9|10)$/u.exec(tail);
    return method.toUpperCase()==='GET' && (tail===':id/:type' || (match && Number(match[1])<=2147483647))
      ? 'queue_retry.manage' : null;
  }
  if (path.startsWith('/adminapi/queue/del/wrong_queue/')) {
    const tail=path.slice('/adminapi/queue/del/wrong_queue/'.length);
    const match=/^([1-9]\d{0,9})\/([1-9]|10)$/u.exec(tail);
    return method.toUpperCase()==='GET' && (tail===':id/:type' || (match && Number(match[1])<=2147483647))
      ? 'queue_clear.manage' : null;
  }
  if (path==='/adminapi/system/timer/save') return method.toUpperCase()==='POST'?'shelf_schedule.create':null;
  if (path.startsWith('/adminapi/system/timer/update/')) {
    const id=path.slice('/adminapi/system/timer/update/'.length);
    return method.toUpperCase()==='POST' && (id===':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id)<=2147483647))
      ? 'shelf_schedule.update' : null;
  }
  if (path.startsWith('/adminapi/system/timer/set_show/')) {
    const tail=path.slice('/adminapi/system/timer/set_show/'.length);
    const match=/^([1-9]\d{0,9})\/[01]$/u.exec(tail);
    return method.toUpperCase()==='GET' && (tail===':id/:is_show' || (match && Number(match[1])<=2147483647))
      ? 'shelf_timer.manage' : null;
  }
  if (path.startsWith('/adminapi/system/timer/del/')) {
    const id=path.slice('/adminapi/system/timer/del/'.length);
    return method.toUpperCase()==='GET' && (id===':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id)<=2147483647))
      ? 'timer_delete.manage' : null;
  }
  if (path === '/adminapi/notify/sms/logout') return method.toUpperCase() === 'GET' ? 'sms_logout.manage' : null;
  if (path === '/adminapi/serve/sms/open') return method.toUpperCase() === 'GET' ? 'serve_sms_open.manage' : null;
  if (path === '/adminapi/serve/open') return method.toUpperCase() === 'GET' ? 'serve_open.manage' : null;
  if (path.startsWith('/adminapi/system/clear/')) return method.toUpperCase()==='GET' &&
    ['/adminapi/system/clear/recycle','/adminapi/system/clear/:type'].includes(path) ? 'product_recycle_clear.manage' : null;
  if (path === '/adminapi/system/refresh_cache/log') return method.toUpperCase() === 'GET' ? 'system_log_archive.manage' : null;
  if (path === '/adminapi/system/hot_product_stock') return method.toUpperCase() === 'POST' ? 'marketing_stock_warm.manage' : null;
  if (path === '/adminapi/system/refresh_cache/cache') return method.toUpperCase() === 'GET' ? 'system_cache.manage' : null;
  if (path.startsWith('/adminapi/setting/city/del/')) {
    const id = path.slice('/adminapi/setting/city/del/'.length);
    return method.toUpperCase() === 'DELETE' && (id === ':city_id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647))
      ? 'city_removal.manage' : null;
  }
  const city = /^\/adminapi\/setting\/city\/(?:add\/(:parent_id|0|[1-9]\d{0,9})|(:id|[1-9]\d{0,9})\/edit)$/u.exec(path);
  if (city) {
    const value = city[1] ?? city[2];
    return (value.startsWith(':') || Number(value) <= 2147483647) && ['GET','HEAD'].includes(method.toUpperCase())
      ? 'city_definition.manage' : null;
  }
  if (path === '/adminapi/file/scan/qrcode' || path === '/adminapi/file/remove/qrcode')
    return method.toUpperCase() === 'GET' ? 'attachment_scan.manage' : null;
  if (path.startsWith('/adminapi/file/scan/image/list/')) {
    const scan = path.slice('/adminapi/file/scan/image/list/'.length);
    return (scan === ':scan_token' || /^[0-9a-f]{32}$/u.test(scan)) && ['GET', 'HEAD'].includes(method.toUpperCase())
      ? 'attachment_scan.manage' : null;
  }
  if (path === '/adminapi/file/scan/upload') return null;
  if (path === '/adminapi/diy/save' || path.startsWith('/adminapi/diy/save/')) {
    const suffix = path.slice('/adminapi/diy/save'.length);
    const valid = ['', '/:id?', '/:id', '/[:id]'].includes(suffix)
      || (/^\/[1-9]\d{0,9}$/u.test(suffix) && Number(suffix.slice(1)) <= 2147483647);
    return valid && method.toUpperCase() === 'POST' ? 'diy_save.manage' : null;
  }
  if (path === '/adminapi/work/contact_action/reservation'
    || /^\/adminapi\/work\/contact_action\/(?:[1-9]\d{0,9}|:id)\/decision-context$/u.test(path)) {
    return ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'enterprise_wechat.manage' : null;
  }
  const welcome = /^\/adminapi\/work\/welcome\/([^/]+)$/u.exec(path);
  if (welcome && ['GET', 'HEAD'].includes(method.toUpperCase())) {
    const id = welcome[1];
    return ['context', 'reservation', 'list', ':id'].includes(id) || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647)
      ? 'work_welcome_detail.view' : null;
  }
  // Keep the existing create form and category writes on their original resolver.
  const productGroup = /^\/adminapi\/product\/label_cate\/([^/]+)$/u.exec(path);
  if (productGroup && productGroup[1] !== 'create' && ['GET', 'HEAD'].includes(method.toUpperCase())) {
    const id = productGroup[1];
    return id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647)
      ? 'product_label_detail.view' : null;
  }
  if (method.toUpperCase() === 'DELETE' && path.startsWith('/adminapi/setting/group/')) {
    const id = path.slice('/adminapi/setting/group/'.length);
    return id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647) ? 'group_removal.manage' : null;
  }
  const groupEdit = /^\/adminapi\/setting\/group\/([^/]+)\/edit$/u.exec(path);
  if (groupEdit) {
    const id = groupEdit[1];
    const valid = id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid && ['GET','HEAD'].includes(method.toUpperCase()) ? 'group_metadata.manage' : null;
  }
  // Retain the established permission check on remote writes that still return 501.
  if (/^\/adminapi\/work\/(?:group_chat_auth|group_template)\/[^/]+$/u.test(path)
    && ['PUT', 'DELETE'].includes(method.toUpperCase())) return undefined;
  if (path.startsWith(deliveryExportPrefix)) {
    const valid = path === deliveryExportTemplate || deliveryExportTarget(path);
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'order_delivery.export' : null;
  }
  for (const [prefix, grant] of [['/adminapi/refund/agree/', 'return_approval.manage'],
    ['/adminapi/supplier/refund/agree/', 'supplier_return_approval.manage']]) {
    if (!path.startsWith(prefix)) continue;
    const raw = path.slice(prefix.length);
    const valid = raw === ':order_id' || (/^[\w-]{1,50}$/u.test(raw) && raw !== '0');
    return valid && method.toUpperCase() === 'GET' ? grant : null;
  }
  for (const [prefix, grant] of [['/adminapi/order/write_update/', 'order_writeoff.manage'],
    ['/adminapi/supplier/order/write_update/', 'supplier_order_writeoff.manage']]) {
    if (!path.startsWith(prefix)) continue;
    const raw = path.slice(prefix.length);
    const valid = raw === ':order_id' || (/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(raw) && !/^0[0-9]*$/u.test(raw));
    return valid && method.toUpperCase() === 'PUT' ? grant : null;
  }
  for (const [prefix, grant] of [['/adminapi/order/order_dump/', 'waybill_label.view'],
    ['/adminapi/supplier/order/order_dump/', 'supplier_waybill_label.view']]) {
    if (!path.startsWith(prefix)) continue;
    const raw = path.slice(prefix.length);
    const valid = raw === ':order_id' || (/^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/u.test(raw) && !/^0[0-9]*$/u.test(raw));
    return valid && ['GET','HEAD'].includes(method.toUpperCase()) ? grant : null;
  }
  const managed = path.startsWith('/adminapi/supplier/order/print/');
  const receipt = managed ? '/adminapi/supplier/order/print/' : '/adminapi/order/print/';
  if (path.startsWith(receipt)) {
    if (!managed && method.toUpperCase() === 'POST') return undefined;
    const id = path.slice(receipt.length);
    const valid = id === ':id' || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647);
    if (!valid || method.toUpperCase() !== 'GET') return null;
    return managed ? 'supplier_order_receipt.manage' : 'order_receipt.manage';
  }
  const proactive = /^\/adminapi\/(supplier\/)?order\/refund\/([^/]+)$/u.exec(path);
  if (proactive && method.toUpperCase() === 'PUT') {
    const id = proactive[2];
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    return proactive[1] ? 'supplier_order_refund_submit.manage' : 'order_refund_submit.manage';
  }
  const approval = /^\/adminapi\/(supplier\/)?refund\/refund\/([^/]+)$/u.exec(path);
  if (approval && method.toUpperCase() === 'PUT') {
    const id = approval[2];
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    return approval[1] ? 'supplier_refund_review_submit.manage' : 'refund_review_submit.manage';
  }
  // POST uses a public order number. The legacy PUTs target a numeric fulfillment ID.
  const dispatch = /^\/adminapi\/(supplier\/)?order\/(split_)?delivery\/([^/]+)$/u.exec(path);
  if (dispatch && method.toUpperCase() === 'PUT') {
    const id = dispatch[3];
    if (id !== ':id' && (!/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    return (dispatch[1] ? 'supplier_' : '') + 'order_' + (dispatch[2] ?? '') + 'dispatch.manage';
  }
  const reminder = /^\/adminapi\/(?:supplier\/)?order\/deliver_remind\/([^/]+)\/([^/]+)$/u.exec(path);
  if (reminder) {
    const valid = (reminder[1] === ':supplier_id' && reminder[2] === ':id') ||
      reminder.slice(1).every(id => /^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid && method.toUpperCase() === 'PUT' ? 'supplier_delivery_reminder.manage' : null;
  }
  const returnPoints = /^\/adminapi\/(supplier\/)?order\/refund_integral\/([^/]+)$/u.exec(path);
  if (returnPoints) {
    const id = returnPoints[2];
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    if (!['GET', 'HEAD', 'PUT'].includes(method.toUpperCase())) return null;
    return returnPoints[1] ? 'supplier_order_integral_refund.manage' : 'order_integral_refund.manage';
  }
  const refusal = '/adminapi/order/no_refund/';
  if (path.startsWith(refusal)) {
    const id = path.slice(refusal.length);
    const valid = id === ':id' || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid && ['GET', 'HEAD', 'PUT'].includes(method.toUpperCase()) ? 'order_refusal.manage' : null;
  }
  const outStatus = '/adminapi/setting/system_out/set_status/';
  if (path.startsWith(outStatus)) {
    const suffix = path.slice(outStatus.length), match = /^([1-9][0-9]{0,9})\/[12]$/u.exec(suffix);
    const valid = suffix === ':id/:status' || (match && Number(match[1]) <= 2147483647);
    return valid && method.toUpperCase() === 'PUT' ? 'external_account.manage' : null;
  }
  // A GET at /setting/config/:menuName belongs to the existing by-name reader.
  const fieldStatus = /^\/adminapi\/setting\/config\/set_status\/([^/]+)\/([^/]+)$/u.exec(path);
  const field = /^\/adminapi\/setting\/config\/([^/]+)(\/edit)?$/u.exec(path);
  if (fieldStatus || field?.[2] || (field && ['PUT', 'DELETE'].includes(method.toUpperCase()))) {
    const id = fieldStatus?.[1] ?? field?.[1] ?? '';
    if (id !== ':id' && (!/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    if (fieldStatus && ![':status', '0', '1'].includes(fieldStatus[2])) return null;
    if (field && !field[2] && method.toUpperCase() === 'DELETE') return 'config_removal.manage';
    const valid = field?.[2] ? ['GET', 'HEAD'].includes(method.toUpperCase()) : method.toUpperCase() === 'PUT';
    return valid ? 'config_definition.manage' : null;
  }
  const built = '/adminapi/setting/config/edit_new_build/';
  if (path.startsWith(built)) {
    const type = path.slice(built.length);
    if (['pc', 'routine', 'app', 'wxopen', 'wechat'].includes(type)) return undefined;
    return [':type', 'city_deliver'].includes(type) && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'city_delivery_settings.view' : null;
  }
  const settings = '/adminapi/setting/config/user/';
  if (path.startsWith(settings)) {
    if (![':type', 'register', 'level', 'svip'].includes(path.slice(settings.length))) return null;
    return method.toUpperCase() === 'POST' ? 'user_settings.manage'
      : ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'user_settings.view' : null;
  }
  const named = '/adminapi/setting/config/get_system/';
  if (path.startsWith(named))
    return [':name', 'pc_logo'].includes(path.slice(named.length)) && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'pc_base.view' : null;
  const couponType = '/adminapi/marketing/coupon/create/';
  if (path.startsWith(couponType)) {
    const valid = [':type', '0', '1', '2'].includes(path.slice(couponType.length));
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'coupon_template.manage' : null;
  }
  const storeLogin = '/adminapi/store/store/login/';
  if (path.startsWith(storeLogin)) {
    const id = path.slice(storeLogin.length);
    return ['GET','HEAD'].includes(method.toUpperCase()) && (id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647))
      ? 'store_login.manage' : null;
  }
  const supplierLogin = '/adminapi/supplier/supplier/login/';
  if (path.startsWith(supplierLogin)) {
    const id = path.slice(supplierLogin.length);
    return ['GET','HEAD'].includes(method.toUpperCase()) && (id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647))
      ? 'supplier_login.manage' : null;
  }
  const loginTarget = '/adminapi/app/wechat/kefu/login/';
  if (path.startsWith(loginTarget)) {
    const id = path.slice(loginTarget.length);
    return ['GET','HEAD'].includes(method.toUpperCase()) && (id === ':id' || (/^[1-9]\d{0,9}$/u.test(id) && Number(id) <= 2147483647))
      ? 'service_login.view' : null;
  }
  const disable = '/adminapi/app/wechat/kefu/set_status/';
  if (path.startsWith(disable)) {
    const tail = path.slice(disable.length);
    const target = /^([1-9][0-9]{0,9})\/0$/u.exec(tail);
    const valid = tail === ':id/:status' || (target && Number(target[1]) <= 2147483647);
    return valid && method.toUpperCase() === 'PUT' ? 'service_account_disable.manage' : null;
  }
  const staff = /^\/adminapi\/app\/wechat\/kefu\/(:id|[0-9]+)(\/edit)?$/u.exec(path);
  if (staff) {
    if (staff[1] !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(staff[1]) || Number(staff[1]) > 2147483647)) return null;
    if (!staff[2] && method.toUpperCase() === 'DELETE') return 'service_account_delete.manage';
    const allowed = staff[2] ? ['GET', 'HEAD'] : ['PUT'];
    return allowed.includes(method.toUpperCase()) ? 'service_profile.manage' : null;
  }
  const profile = /^\/adminapi\/user\/user\/([^/]+)\/edit$/u.exec(path);
  if (profile) {
    const valid = profile[1] === ':id' || (/^[1-9][0-9]{0,9}$/u.test(profile[1]) && Number(profile[1]) <= 2147483647);
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'user.manage' : null;
  }
  const notification = '/adminapi/setting/notification/set_status/';
  if (path.startsWith(notification)) {
    const tail = path.slice(notification.length);
    const inbox = /^is_system\/[01]\/([1-9][0-9]{0,9})$/u.exec(tail);
    const valid = tail === ':type/:status/:id' || (inbox && Number(inbox[1]) <= 2147483647);
    return valid && method.toUpperCase() === 'PUT' ? 'notification.manage' : null;
  }
  const attributes = /^\/adminapi\/product\/product\/attrs\/([^/]+)\/(.*)$/u.exec(path);
  if (attributes) {
    const [, id, type] = attributes;
    const valid = (id === ':id' && type === ':type')
      || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647 && /^[0-4]$/u.test(type));
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'product.manage' : null;
  }
  const integralVisibility = /^\/adminapi\/marketing\/integral\/set_show\/(.*)$/u.exec(path);
  if (integralVisibility) {
    const suffix = integralVisibility[1];
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    const valid = suffix === ':id/:is_show' || (match && Number(match[1]) <= 2147483647);
    return valid && method.toUpperCase() === 'PUT' ? 'activity.manage' : null;
  }
  const integral = /^\/adminapi\/marketing\/integral\/(:id|[0-9]+)$/u.exec(path);
  if (integral && ['POST', 'DELETE'].includes(method.toUpperCase())) {
    const id = integral[1];
    const valid = id === ':id' || (id === '0' && method.toUpperCase() === 'POST')
      || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid ? 'activity.manage' : null;
  }
  const application = /^\/adminapi\/agent\/division\/apply\/examine\/([^/]+)\/([^/]+)$/u.exec(path);
  if (application) {
    const [, id, type] = application;
    const valid = (id === ':id' && type === ':type') ||
      (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647 && (type === '0' || type === '1'));
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'division.manage' : null;
  }
  const divisionForm = /^\/adminapi\/agent\/division(?:_agent|_staff)?\/form\/([^/]+)$/u.exec(path);
  if (divisionForm) {
    const uid = divisionForm[1];
    const valid = uid === ':uid' || (/^[1-9][0-9]{0,9}$/u.test(uid) && Number(uid) <= 2147483647);
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'division.manage' : null;
  }
  const codeWrite = /^\/adminapi\/work\/channel\/code\/([^/]+)$/u.exec(path);
  if (codeWrite && ['PUT', 'DELETE'].includes(method.toUpperCase())) {
    const id = codeWrite[1];
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    return method.toUpperCase() === 'PUT' ? 'work_channel_name.manage' : 'work_channel_archive.manage';
  }
  const workCategory = /^\/adminapi\/work\/channel\/cate\/([^/]+)(\/edit)?$/u.exec(path);
  if (workCategory && workCategory[1] !== 'create') {
    const id = workCategory[1];
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    if (workCategory[2]) return ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'work_channel_category.manage' : null;
    return ['PUT', 'DELETE'].includes(method.toUpperCase()) ? 'enterprise_wechat.manage' : null;
  }
  const couponStatus = /^\/adminapi\/marketing\/coupon\/released\/([^/]+)\/status$/u.exec(path);
  if (couponStatus) {
    const id = couponStatus[1];
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)) return null;
    return ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'coupon.manage' : null;
  }
  const supplierForm = /^\/adminapi\/supplier\/supplier\/(?:create|([^/]+)\/edit)$/u.exec(path);
  if (supplierForm) {
    const id = supplierForm[1];
    if (id && id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)) return null;
    return ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'supplier_directory.manage' : null;
  }
  const uploadWay = '/adminapi/file/set/way_data/';
  if (path.startsWith(uploadWay)) {
    const way = path.slice(uploadWay.length);
    return method.toUpperCase() === 'GET' && (way === ':is_way' || /^[012]$/u.test(way)) ? 'attachment.manage' : null;
  }
  const issueStatus = '/adminapi/marketing/coupon/status/';
  if (path.startsWith(issueStatus) && path.slice(issueStatus.length).includes('/')) {
    const suffix = path.slice(issueStatus.length);
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    return method.toUpperCase() === 'GET' && (suffix === ':id/:status' || (match && Number(match[1]) <= 2_147_483_647))
      ? 'coupon.manage' : null;
  }
  const freight = '/adminapi/freight/express/';
  if (path.startsWith(freight) && ['GET', 'HEAD'].includes(method.toUpperCase())) {
    const id = path.slice(freight.length);
    if (id === 'create') return 'express.manage';
    if (id === ':id' || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2_147_483_647)) return 'express.view';
    // Keep the older sync and edit routes under their own permission resolver.
    return undefined;
  }
  const groupHistory = /^\/adminapi\/setting\/(order|poster|seckill|usermenu)_data(\/.*)?$/u.exec(path);
  if (groupHistory) {
    const grant = new Map([['order', 'order_images.manage'], ['poster', 'poster_images.manage'],
      ['seckill', 'seckill_group.manage'], ['usermenu', 'user_menu_group.manage']]).get(groupHistory[1]);
    if (grant) {
      const suffix = groupHistory[2] ?? '', verb = method.toUpperCase();
      const id = (value: string) => value === ':id' || (/^[1-9]\d{0,9}$/u.test(value) && Number(value) <= 2147483647);
      const parts = suffix.split('/');
      if (verb === 'POST' && !suffix) return grant;
      if (['GET', 'HEAD'].includes(verb) && (suffix === '/create' || (parts.length === 3 && parts[2] === 'edit' && id(parts[1])))) return grant;
      if (['PUT', 'DELETE'].includes(verb) && parts.length === 2 && id(parts[1])) return grant;
      if (verb === 'PUT' && parts.length === 4 && parts[1] === 'set_status' && id(parts[2]) && ['0', '1', ':status'].includes(parts[3])) return grant;
    }
    return ['GET', 'HEAD'].includes(method.toUpperCase()) && (!groupHistory[2] || groupHistory[2] === '/header')
      ? 'group_definition.view' : null;
  }
  const sign = '/adminapi/setting/sign_data';
  if (path === sign || path.startsWith(sign + '/')) {
    const suffix = path.slice(sign.length);
    const verb = method.toUpperCase();
    const read = verb === 'GET' || verb === 'HEAD';
    if (!suffix) return read ? 'sign_day_config.view' : verb === 'POST' ? 'sign_day_config.manage' : null;
    if (read && ['/header', '/create', '/:id/edit'].includes(suffix)) return 'sign_day_config.view';
    if (verb === 'PUT' && suffix === '/set_status/:id/:status') return 'sign_day_config.manage';
    if ((verb === 'PUT' || verb === 'DELETE') && suffix === '/:id') return 'sign_day_config.manage';
    const valid = (match: RegExpExecArray | null) => !!match && Number(match[1]) <= 2_147_483_647;
    if (read && valid(/^\/([1-9]\d{0,9})\/edit$/u.exec(suffix))) return 'sign_day_config.view';
    if (verb === 'PUT' && valid(/^\/set_status\/([1-9]\d{0,9})\/[01]$/u.exec(suffix))) return 'sign_day_config.manage';
    if ((verb === 'PUT' || verb === 'DELETE') && valid(/^\/([1-9]\d{0,9})$/u.exec(suffix))) return 'sign_day_config.manage';
    return null;
  }
  const category = /^\/adminapi\/(file\/category|user\/user_label_cate)\/([^/]+)$/u.exec(path);
  if (category) {
    // Preserve the established create/all forms and PUT/DELETE targets.
    const id = category[2];
    if (['create', 'all'].includes(id) || !['GET', 'HEAD'].includes(method.toUpperCase())) return undefined;
    if (id !== ':id' && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)) return null;
    return category[1] === 'file/category' ? 'attachment.view' : 'label.view';
  }
  const templateEditor = /^\/adminapi\/app\/(?:routine|wechat\/template)\/([^/]+)\/edit$/u.exec(path);
  if (templateEditor) {
    const id = templateEditor[1];
    const valid = id === ':id' || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2_147_483_647);
    return valid && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'notification.manage' : null;
  }
  const templateStatus = /^\/adminapi\/app\/(?:routine|wechat\/template)\/set_status\/(.*)$/u.exec(path);
  if (templateStatus) {
    const suffix = templateStatus[1];
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    const valid = suffix === ':id/:status' || (match && Number(match[1]) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'PUT' ? 'notification.manage' : null;
  }
  const saveChannel = '/adminapi/app/wechat_qrcode/save/';
  if (path.startsWith(saveChannel)) {
    const id = path.slice(saveChannel.length);
    const valid = id === ':id' || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid && method.toUpperCase() === 'POST' ? 'wechat_channel_text.manage' : null;
  }
  const channel = '/adminapi/app/wechat_qrcode/set_status/';
  if (path.startsWith(channel)) {
    const suffix = path.slice(channel.length);
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    const valid = suffix === ':id/:status' || (match && Number(match[1]) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'PUT' ? 'wechat_qrcode.manage' : null;
  }
  const keyword = '/adminapi/app/wechat/keyword/';
  if (path.startsWith(keyword)) {
    const verb = method.toUpperCase();
    // GET and HEAD stay under the established, separate WeChat read resolver.
    if (verb === 'GET' || verb === 'HEAD') return undefined;
    const suffix = path.slice(keyword.length);
    if (verb === 'PUT') {
      const match = /^set_status\/([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
      return suffix === 'set_status/:id/:status' || (match && Number(match[1]) <= 2_147_483_647)
        ? 'wechat_content.manage' : null;
    }
    const valid = suffix === ':id' || (suffix === '0' && verb === 'POST')
      || (/^[1-9][0-9]{0,9}$/u.test(suffix) && Number(suffix) <= 2_147_483_647);
    return valid && (verb === 'POST' || verb === 'DELETE') ? 'wechat_content.manage' : null;
  }
  const groom = '/adminapi/diy/groom_list/';
  if (path.startsWith(groom)) {
    const type = path.slice(groom.length);
    return (type === ':type' || /^[1-5]$/u.test(type)) && ['GET', 'HEAD'].includes(method.toUpperCase())
      ? 'dise.author_selection_view' : null;
  }
  const themeRead = '/adminapi/diy/get_color_change/';
  if (path.startsWith(themeRead)) {
    const type = path.slice(themeRead.length);
    return (type === ':type' || type === 'color_change') && ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'theme_settings.view' : null;
  }
  const themeWrite = '/adminapi/diy/color_change/';
  if (path.startsWith(themeWrite)) {
    const suffix = path.slice(themeWrite.length);
    return (suffix === ':status/:type' || /^[1-6]\/color_change$/u.test(suffix)) && method.toUpperCase() === 'PUT' ? 'theme_settings.manage' : null;
  }
  const verify = '/adminapi/marketing/video/verify/';
  if (path.startsWith(verify)) {
    const tail = path.slice(verify.length);
    const match = /^([1-9][0-9]{0,9})\/1$/u.exec(tail);
    const valid = tail === ':id/:verify' || (match && Number(match[1]) <= 2147483647);
    return valid && method.toUpperCase() === 'GET' ? 'short_video_review.manage' : null;
  }
  const videoAction = /^\/adminapi\/marketing\/video\/(take_down|del|save)\/([^/]+)$/u.exec(path);
  if (videoAction) {
    const [, target, id] = videoAction;
    if (id !== ':id' && (!/^[1-9]\d{0,9}$/u.test(id) || Number(id) > 2147483647)) return null;
    if (target === 'save') return method.toUpperCase() === 'POST' ? 'short_video_edit.manage' : null;
    if (target === 'del') return method.toUpperCase() === 'DELETE' ? 'short_video_delete.manage' : null;
    return method.toUpperCase() === 'GET' ? 'short_video_takedown.manage' : null;
  }
  if (path === '/adminapi/marketing/video/comment/save_fictitious')
    return method.toUpperCase() === 'POST' ? 'short_video_sample.manage' : null;
  const moderation = /^\/adminapi\/marketing\/video\/comment\/([^/]+)$/u.exec(path);
  if (moderation) {
    const id = moderation[1];
    const valid = id === ':id' || (/^[1-9][0-9]{0,9}$/u.test(id) && Number(id) <= 2147483647);
    return valid && method.toUpperCase() === 'DELETE' ? 'short_video_moderate.manage' : null;
  }
  const clip = /^\/adminapi\/marketing\/video\/set_(recommend|status)\/(.*)$/u.exec(path);
  if (clip) {
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(clip[2]);
    const valid = clip[2] === ':id/:' + clip[1] || (match && Number(match[1]) <= 2147483647);
    return valid && method.toUpperCase() === 'GET' ? 'short_video_curate.manage' : null;
  }
  const marketing = /^\/adminapi\/marketing\/(activity_frame|activity_background|discounts)\/set_status\/(.*)$/u.exec(path);
  if (marketing) {
    const suffix = marketing[2];
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    const valid = suffix === ':id/:status' || (match && Number(match[1]) <= 2_147_483_647);
    if (!valid || method.toUpperCase() !== 'GET') return null;
    return marketing[1] === 'discounts' ? 'activity.manage' : marketing[1] + '.manage';
  }
  const account = '/adminapi/user/set_status/';
  if (path.startsWith(account)) {
    const suffix = path.slice(account.length);
    const match = /^[01]\/([1-9][0-9]{0,9})$/u.exec(suffix);
    const valid = suffix === ':status/:id' || (match && Number(match[1]) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'PUT' ? 'user.manage' : null;
  }
  const adjust = '/adminapi/user/update_other/';
  if (path.startsWith(adjust)) {
    // Leave the existing POST /:uid handler under its original permission resolver.
    if (method.toUpperCase() === 'POST') return undefined;
    const suffix = path.slice(adjust.length);
    const valid = suffix === ':id' || (/^[1-9][0-9]{0,9}$/u.test(suffix) && Number(suffix) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'PUT' ? 'user.manage' : null;
  }
  const review = '/adminapi/agent/promoter/apply/examine/';
  if (path.startsWith(review)) {
    const suffix = path.slice(review.length);
    const match = /^([1-9][0-9]{0,9})\/([1-9][0-9]{0,9})\/[12]$/u.exec(suffix);
    const valid = suffix === ':id/:uid/:status' || (match && Number(match[1]) <= 2_147_483_647 && Number(match[2]) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'GET' ? 'distribution.manage' : null;
  }
  const feedback = '/adminapi/app/feedback/';
  if (path.startsWith(feedback)) {
    const [id, suffix, ...extra] = path.slice(feedback.length).split('/');
    if (extra.length || (id !== ':id' && (!id || !/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647))) return null;
    if (suffix === 'edit') return ['GET', 'HEAD'].includes(method.toUpperCase()) ? 'feedback.view' : null;
    return suffix === undefined && ['PUT', 'DELETE'].includes(method.toUpperCase()) ? 'feedback.manage' : null;
  }
  const storeShow = '/adminapi/store/store/set_show/';
  const show = path.startsWith(storeShow) ? storeShow : '/adminapi/product/product/set_show/';
  if (path.startsWith(show)) {
    const suffix = path.slice(show.length);
    const match = /^([1-9][0-9]{0,9})\/[01]$/u.exec(suffix);
    const valid = suffix === ':id/:is_show' || (match && Number(match[1]) <= 2_147_483_647);
    return valid && method.toUpperCase() === 'PUT' ? (show === storeShow ? 'store.manage' : 'product.manage') : null;
  }
  const separator = path.lastIndexOf('/') + 1;
  const prefix = path.slice(0, separator);
  const template = prefix + (prefix === '/adminapi/marketing/video/comment/fictitious/' ? ':video_id'
    : prefix === '/adminapi/user/member_card/index/' ? ':card_batch_id'
    : ['/adminapi/user/label/', '/adminapi/agent/stair/delete_system_spread/', '/adminapi/agent/stair/delete_spread/']
      .includes(prefix) ? ':uid' : ':id');
  const dynamic = !reads.has(path) && !writes.has(path) && (reads.has(template) || writes.has(template));
  const key = dynamic ? template : path;
  if (dynamic && path !== template) {
    const id = path.slice(separator);
    const create = id === '0' && (key.endsWith('/save/:id') || key === '/adminapi/store/store/:id'
      || (key === '/adminapi/user/label/:uid' && ['GET', 'HEAD'].includes(method.toUpperCase())));
    if (!create && (!/^[1-9][0-9]{0,9}$/u.test(id) || Number(id) > 2_147_483_647)) return null;
  }
  if (method.toUpperCase() === 'DELETE') {
    if (key === '/adminapi/user/user/:id') return 'user_removal.manage';
    if (key === '/adminapi/app/routine/:id') return 'routine_template_delete.manage';
    if (key === '/adminapi/app/wechat/template/:id') return 'wechat_template_delete.manage';
  }
  const read = reads.get(key);
  if (read && ['GET', 'HEAD'].includes(method.toUpperCase())) return read;
  const write = writes.get(key);
  if (write) return method.toUpperCase() === write[0] ? write[1] : null;
  return read ? null : undefined;
}
