import { motion } from 'motion/react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { usePageMeta, META } from '../lib/pageMeta';

export function RefundPolicy() {
  usePageMeta(META.refunds);

  return (
    <div className="shell-wide pt-24 sm:pt-32 pb-16 sm:pb-20">
      <Link to="/" className="inline-flex items-center gap-2 text-sm font-medium text-black hover:underline underline-offset-4 mb-12">
        <ArrowLeft className="h-4 w-4" /> Back to home
      </Link>

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-col gap-8"
      >
        <div className="flex flex-col gap-4">
          <h1 className="text-4xl sm:text-5xl font-black tracking-tighter uppercase">Refund Policy</h1>
        </div>

        <div className="measure-prose flex flex-col gap-12 text-black body-longform [&>p+p]:-mt-8">
          <p>This page covers what happens to your money. For the process of cancelling an order or flagging an item to send back, see our <Link to="/returns" className="font-bold text-black underline">Returns</Link> page.</p>

          <section className="flex flex-col gap-4">
            <h2 className="text-xl font-black uppercase tracking-tight text-black">When a Refund Applies</h2>
            <p>Every item here is one of a kind, so we do not refund a change of mind or a wrong fit. We do refund when:</p>
            <ul className="list-disc pl-6 flex flex-col gap-2">
              <li>An order is cancelled before we dispatch it</li>
              <li>The item is materially misrepresented compared to its listing</li>
              <li>The item has undisclosed damage not shown or mentioned in the listing</li>
              <li>You received the wrong item</li>
            </ul>
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-xl font-black uppercase tracking-tight text-black">Timeline</h2>
            <p>Pre-shipment cancellations are refunded within 5-7 business days of the cancellation request. Exception claims (misrepresented, damaged, or wrong item) are refunded within 5-7 business days of our support team approving the claim, which itself happens within 48 hours of you submitting your order number and photos.</p>
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-xl font-black uppercase tracking-tight text-black">How You're Refunded</h2>
            <p>Refunds are issued to the original payment method used at checkout via Razorpay. We cannot issue refunds to a different card, account, or UPI ID than the one used to pay.</p>
            <p>If you used a <Link to="/terms#promo-codes" className="font-bold text-black underline">promo code</Link>, we refund the amount you actually paid.</p>
          </section>

          <section className="flex flex-col gap-4">
            <h2 className="text-xl font-black uppercase tracking-tight text-black">Need help?</h2>
            <p>Reach out any time at <a href="mailto:contact@zarketplace.com" className="font-bold text-black underline">contact@zarketplace.com</a>.</p>
          </section>
        </div>
      </motion.div>
    </div>
  );
}
