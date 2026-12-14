# VeyaShip Shopify 归因扩展

该 Theme App Extension 读取广告落地页中的 `veya_click_id`，在浏览器本地保存
7 天，并写入 Shopify Cart Attributes。Shopify Checkout 会把 Cart Attributes
同步到订单 Note Attributes，后端订单利润同步再按该标识完成唯一归因。

不读取客户邮箱、电话、地址或支付信息。
