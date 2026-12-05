let scriptPromise = null;

export function loadRazorpayScript() {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser required'));
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://checkout.razorpay.com/v1/checkout.js"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.Razorpay));
      existing.addEventListener('error', () => reject(new Error('RAZORPAY_LOAD_FAILED')));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.onload = () => {
      if (window.Razorpay) resolve(window.Razorpay);
      else reject(new Error('RAZORPAY_LOAD_FAILED'));
    };
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error('RAZORPAY_LOAD_FAILED'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export async function openRazorpayCheckout({ keyId, razorpayOrderId, amountPaise, storeName, prefill }) {
  const Razorpay = await loadRazorpayScript();
  return new Promise((resolve, reject) => {
    const rzp = new Razorpay({
      key: keyId,
      amount: amountPaise,
      currency: 'INR',
      name: storeName || 'Manshu Kirana Store',
      order_id: razorpayOrderId,
      prefill: prefill || {},
      theme: { color: '#176B2E' },
      handler(response) {
        resolve({
          razorpayOrderId: response.razorpay_order_id,
          razorpayPaymentId: response.razorpay_payment_id,
          razorpaySignature: response.razorpay_signature,
        });
      },
      modal: {
        ondismiss() {
          reject(Object.assign(new Error('Payment dismissed'), { code: 'PAYMENT_DISMISSED' }));
        },
      },
    });
    rzp.on?.('payment.failed', (resp) => {
      reject(
        Object.assign(new Error(resp?.error?.description || 'Payment failed'), {
          code: 'PAYMENT_FAILED',
        }),
      );
    });
    rzp.open();
  });
}
