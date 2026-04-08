import { Inject, Injectable, forwardRef } from '@nestjs/common';
import { Response, Request } from 'express';
import { OrderService } from 'src/order/service/order.service';
const axios = require('axios').default;
const CryptoJS = require('crypto-js');
const moment = require('moment');
const qs = require('qs');

const config = {
  app_id: '2553',
  key1: 'PcY4iZIKFCIdgZvA6ueMcMHHUbRLYjPL',
  key2: 'kLtgPl8HHhfvMuDHPwKfgfsY4Ydm9eIz',
  endpoint: 'https://sb-openapi.zalopay.vn/v2/create',
};

@Injectable()
export class PaymentService {
  constructor(
    @Inject(forwardRef(() => OrderService))
    private readonly orderService: OrderService,
  ) {}
  async createZaloPayment(price: number, orderId: string) {
    const embed_data = { orderId: orderId };
    console.log('embed_data in create zalo payment:', embed_data);

    const items = [
      {
        itemid: orderId,
        itemname: 'Đơn hàng adidas',
        itemprice: price,
        itemquantity: 1,
      },
    ];
    const transID = Math.floor(Math.random() * 1000000);
    const order = {
      app_id: config.app_id,
      app_trans_id: `${moment().format('YYMMDD')}_${transID}`, // translation missing: vi.docs.shared.sample_code.comments.app_trans_id
      app_user: 'user123',
      app_time: Date.now(),
      item: JSON.stringify(items),
      embed_data: JSON.stringify(embed_data),
      amount: price,
      description: `Curnon - Payment for the order #${transID}`,
      bank_code: '',
      mac: '',
      callback_url:
        'https://fe24-2402-800-6105-d2-419d-d78a-281d-3ef6.ngrok-free.app/api/payment/zalopayCallback',
    };

    // appid|app_trans_id|appuser|amount|apptime|embeddata|item
    const data =
      config.app_id +
      '|' +
      order.app_trans_id +
      '|' +
      order.app_user +
      '|' +
      order.amount +
      '|' +
      order.app_time +
      '|' +
      order.embed_data +
      '|' +
      order.item;

    order['mac'] = CryptoJS.HmacSHA256(data, config.key1).toString();

    try {
      console.log('Order data:', JSON.stringify(order, null, 2));
      const res = await axios.post(config.endpoint, qs.stringify(order), {
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
        },
      });
      return res.data;
    } catch (err) {
      throw err;
    }
  }

  async handleCallbackZaloPayment(req: Request, res: Response) {
    let result = {
      return_code: 0,
      return_message: '',
    };

    try {
      let dataStr = req.body.data;
      let reqMac = req.body.mac;

      let mac = CryptoJS.HmacSHA256(dataStr, config.key2).toString();

      // kiểm tra callback hợp lệ (đến từ ZaloPay server)
      if (reqMac != mac) {
        result.return_code = -1;
        result.return_message = 'mac not equal';
      } else {
        const key2 = config.key2;
        let dataJson = JSON.parse(dataStr);
        const embed_data = JSON.parse(dataJson.embed_data);

        await this.orderService.updatePaymentStatus(embed_data.orderId, '');

        result.return_code = 1;
        result.return_message = 'success';
      }
    } catch (ex) {
      result.return_message = ex.message;
    }

    res.json(result);
    return result;
  }
}
