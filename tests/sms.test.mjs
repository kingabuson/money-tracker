import test from 'node:test';
import assert from 'node:assert/strict';
import { isMoneySms, smsDate, smsRef, smsVpa, amazonPayMail } from '../js/sms.js';

const debit = 'Rs.320.50 debited from A/c XX0000 on 13-12-26 to VPA swiggy.stores@axb (UPI Ref No 600000000001). Not you? Call 1800.';

test('only money-moved alerts pass the filter', () => {
  assert.equal(isMoneySms(debit), true);
  assert.equal(isMoneySms('INR 1,000.00 credited to A/c XX0000 on 12-12-2026.'), true);
  assert.equal(isMoneySms('123456 is your OTP to pay Rs.500 at Amazon. Do not share.'), false);
  assert.equal(isMoneySms('Rs.799 will be debited on 15-12-2026 for your Netflix autopay.'), false);
  assert.equal(isMoneySms('Your payment of Rs.200 failed.'), false);
  assert.equal(isMoneySms('Meet at 5?'), false);
});

test('date, ref and handle come out of the SMS', () => {
  const at = Date.parse('2026-12-13T10:00:00+05:30');
  assert.equal(smsDate(debit, at), '2026-12-13');
  assert.equal(smsDate('Rs 50 spent on 12 Dec 2026 at BMTC', at), '2026-12-12');
  assert.equal(smsDate('Rs 50 debited. Ref 1234', at), '2026-12-13');
  assert.equal(smsDate('Rs 50 debited on 01-01-20', at), '2026-12-13'); // too far from arrival
  assert.equal(smsRef(debit), '600000000001');
  assert.equal(smsVpa(debit), 'swiggy.stores@axb');
});

test('Amazon Pay receipt email subjects are read', () => {
  const subj = 'Your payment of ₹ 478.0 to Blinkit. was successful';
  assert.equal(isMoneySms(subj), true);
  assert.deepEqual(amazonPayMail(subj), { amount: 47800, merchant: 'Blinkit' });
  assert.deepEqual(amazonPayMail('Your payment of ₹ 1,250.50 to Zomato was successful'), { amount: 125050, merchant: 'Zomato' });
  assert.equal(amazonPayMail('Your payment of ₹ 478.0 to Blinkit. was unsuccessful'), null);
  assert.equal(isMoneySms('Your payment of ₹ 478.0 to Blinkit. was unsuccessful'), false);
});

test('wallet mail: any Amazon wording without bank details is a wallet payment', async () => {
  const { walletMail } = await import('../js/sms.js');
  assert.deepEqual(walletMail('Your payment of ₹ 478.0 to Blinkit. was successful'), { amount: 47800, merchant: 'Blinkit' });
  assert.deepEqual(walletMail('You paid ₹50 to Corner Shop'), { amount: 5000, merchant: 'Corner Shop' });
  assert.deepEqual(walletMail('Payment of Rs. 240.00 sent to Tea Stall successfully'), { amount: 24000, merchant: 'Tea Stall' });
  assert.equal(walletMail('Rs.120.00 debited from A/c XX0000 on 13-12-26 to VPA shop@okaxis (UPI Ref No 600000000099).'), null);
  assert.equal(walletMail('₹50 cashback credited to your Amazon Pay balance'), null);
  assert.equal(walletMail('Your payment of ₹ 99.0 to Zepto. was unsuccessful'), null);
  assert.equal(walletMail('Your OTP for payment of Rs 50 is 1234'), null);
});
