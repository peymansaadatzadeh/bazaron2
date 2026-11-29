'use client'

import { useEffect, useState } from 'react'
import { supabase } from '../../../lib/supabase'
import { useRouter } from 'next/navigation'
import Link from 'next/link'

export default function CustomerOrdersPage() {
  const [groupedOrders, setGroupedOrders] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [selectedGroup, setSelectedGroup] = useState<any>(null)
  const [processingItem, setProcessingItem] = useState<string | null>(null)
  const [removeError, setRemoveError] = useState('')
  
  const [showRatingModal, setShowRatingModal] = useState(false)
  const [courierRating, setCourierRating] = useState(0)
  const [courierComment, setCourierComment] = useState('')
  const [submittingRating, setSubmittingRating] = useState(false)

  const router = useRouter()

  const fetchMyOrders = async () => {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { router.push('/login'); return }

    const { data, error } = await supabase
      .from('orders')
      .select(`
        *,
        stores(id, name),
        courier:profiles!courier_id (full_name, phone_number),
        order_items (
          *,
          products (image_url)
        )
      `)
      .eq('customer_id', session.user.id)
      .order('created_at', { ascending: false })

    if (!error && data) {
      const groups: any = {}
      const statusPriority: any = {
        cancelled: 0, pending_admin_review: 1, pending_payment: 2, paid: 3, shipped: 4, delivered: 5
      }

      data.forEach((order: any) => {
        const groupId = order.payment_group_id || order.id
        if (!groups[groupId]) {
          groups[groupId] = { id: groupId, date: order.created_at, status: order.status, orders: [] }
        }
        groups[groupId].orders.push(order)
        
        if ((statusPriority[order.status] ?? 99) < (statusPriority[groups[groupId].status] ?? 99)) {
          groups[groupId].status = order.status
        }
      })

      setGroupedOrders(Object.values(groups))
      
      if (selectedGroup) {
        const updatedGroup = Object.values(groups).find((g: any) => g.id === selectedGroup.id)
        if (updatedGroup) setSelectedGroup(updatedGroup)
      }
    }
    setLoading(false)
  }

  useEffect(() => {
    fetchMyOrders()
  }, [router])

  const handleApprovePrice = async (itemId: string) => {
    setProcessingItem(itemId)
    setRemoveError('')
    const { error } = await supabase.from('order_items').update({ price_changed: false }).eq('id', itemId)
    if (error) setRemoveError('خطا در تایید قیمت: ' + error.message)
    else await fetchMyOrders()
    setProcessingItem(null)
  }

  const handleRemoveItem = async (item: any) => {
    if (!confirm('آیا از حذف این محصول از فاکتور مطمئن هستید؟')) return
    setProcessingItem(item.id)
    setRemoveError('')
    
    try {
      const { error } = await supabase.rpc('remove_customer_item', {
        p_item_id: item.id
      })

      if (error) throw new Error(`خطای دیتابیس: ${error.message}`)
      
      await fetchMyOrders()
    } catch (error: any) {
      console.error("خطای حذف:", error)
      setRemoveError(error.message || "خطای ناشناخته در حذف محصول")
    } finally {
      setProcessingItem(null)
    }
  }

  const handleConfirmReceipt = async () => {
    if (!selectedGroup) return
    if (!confirm('آیا کالاهای این فاکتور را دریافت کرده‌اید؟')) return

    try {
      const orderIds = selectedGroup.orders.filter((o: any) => o.status === 'shipped').map((o: any) => o.id)
      if (orderIds.length === 0) { alert('سفارش ارسال‌شده‌ای برای تأیید وجود ندارد.'); return }

      const { data: updatedData, error } = await supabase.from('orders').update({ status: 'delivered' }).in('id', orderIds).select('id')
      if (error) throw error
      if (!updatedData || updatedData.length === 0) throw new Error('سیستم دیتابیس اجازه تغییر وضعیت را نداد.')

      setShowRatingModal(true)
      
    } catch (error: any) {
      alert(`خطا در تأیید دریافت: ${error.message}`)
    }
  }

  const handleSubmitCourierRating = async () => {
    if (courierRating === 0) {
      alert('لطفاً ابتدا با کلیک روی ستاره‌ها، به پیک امتیاز دهید.')
      return
    }
    
    setSubmittingRating(true)
    try {
      const orderIds = selectedGroup.orders.map((o: any) => o.id)
      const { error } = await supabase
        .from('orders')
        .update({ 
          courier_rating: courierRating,
          courier_comment: courierComment
        })
        .in('id', orderIds)

      if (error) throw error
      
      alert('امتیاز شما با موفقیت برای پیک ثبت شد. متشکریم!')
      setShowRatingModal(false)
      setSelectedGroup(null)
      setCourierRating(0)
      setCourierComment('')
      await fetchMyOrders()
    } catch (error: any) {
      alert(error.message)
    } finally {
      setSubmittingRating(false)
    }
  }

  const getStatusDisplay = (status: string) => {
    switch (status) {
      case 'pending_admin_review': return { text: 'در انتظار بررسی موجودی', color: 'bg-orange-100 text-orange-700' }
      case 'pending_payment': return { text: 'آماده پرداخت', color: 'bg-blue-100 text-blue-700' }
      case 'paid': return { text: 'پرداخت شده', color: 'bg-green-100 text-green-700' }
      case 'shipped': return { text: 'در حال ارسال', color: 'bg-purple-100 text-purple-700' }
      case 'delivered': return { text: 'تحویل داده شد', color: 'bg-teal-100 text-teal-700' }
      case 'cancelled': return { text: 'لغو شده', color: 'bg-red-100 text-red-700' }
      default: return { text: status, color: 'bg-gray-100 text-gray-700' }
    }
  }

  if (loading) return <div className="flex justify-center items-center min-h-screen bg-gray-50"><div className="animate-spin rounded-full h-16 w-16 border-t-4 border-b-4 border-indigo-600"></div></div>

  let pureProductsTotal = 0
  let totalShippingCost = 0
  let deductedAmount = 0

  if (selectedGroup) {
    selectedGroup.orders.forEach((order: any) => {
      totalShippingCost += (order.shipping_cost || 0)
      order.order_items.forEach((item: any) => {
        if (item.item_status === 'available') pureProductsTotal += item.total_price
        else if (item.item_status === 'out_of_stock' || item.item_status === 'removed_by_customer') deductedAmount += item.total_price;
      })
    })
  }
  const finalTotal = pureProductsTotal + totalShippingCost

  return (
    <div dir="rtl" className="min-h-screen bg-gray-50 p-4 sm:p-8">
      <div className="max-w-5xl mx-auto">
        <div className="flex justify-between items-center mb-8 bg-white p-5 rounded-3xl shadow-sm border border-gray-100">
          <h1 className="text-2xl font-bold text-gray-800">سفارش‌های من</h1>
          <Link href="/dashboard" className="text-indigo-600 font-bold hover:underline">بازگشت به داشبورد</Link>
        </div>

        {groupedOrders.length === 0 ? (
          <div className="bg-white p-12 text-center rounded-3xl shadow-sm border border-gray-100 text-gray-500">شما هنوز هیچ سفارشی ثبت نکرده‌اید.</div>
        ) : (
          <div className="bg-white rounded-3xl shadow-sm border border-gray-100 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-right">
                <thead className="bg-gray-50 border-b border-gray-100 text-sm text-gray-600">
                  <tr>
                    <th className="p-5 font-bold">تاریخ و ساعت</th>
                    <th className="p-5 font-bold">کد فاکتور</th>
                    <th className="p-5 font-bold">مبلغ کل</th>
                    <th className="p-5 font-bold">وضعیت</th>
                    <th className="p-5 font-bold text-center">عملیات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {groupedOrders.map((group) => {
                    const statusInfo = getStatusDisplay(group.status)
                    const date = new Date(group.date).toLocaleDateString('fa-IR', { hour: '2-digit', minute: '2-digit' })
                    const isPendingPayment = group.status === 'pending_payment'
                    const isShipped = group.status === 'shipped'
                    const isDelivered = group.status === 'delivered'
                    const isCancelled = group.status === 'cancelled'
                    
                    let groupTotal = 0;
                    group.orders.forEach((o: any) => {
                      o.order_items.forEach((item: any) => {
                        if (item.item_status === 'available') groupTotal += item.total_price;
                      })
                      groupTotal += (o.shipping_cost || 0);
                    });

                    return (
                      <tr key={group.id} className="hover:bg-gray-50/50 transition-colors">
                        <td className="p-5 text-sm text-gray-800">{date}</td>
                        <td className="p-5 font-mono text-xs text-gray-600">{group.id.split('-')[0].toUpperCase()}</td>
                        <td className="p-5 font-bold text-gray-800">{groupTotal.toLocaleString()} <span className="text-xs font-normal text-gray-500">تومان</span></td>
                        <td className="p-5"><span className={`px-3 py-1.5 rounded-full text-xs font-bold ${statusInfo.color}`}>{statusInfo.text}</span></td>
                        <td className="p-5 text-center flex justify-center gap-2">
                          <button 
                            onClick={() => { 
                              setSelectedGroup(group); 
                              setCourierRating(group.orders[0].courier_rating || 0);
                              setCourierComment(group.orders[0].courier_comment || '');
                              setRemoveError('');
                            }}
                            className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
                              isPendingPayment ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm' : 
                              isShipped ? 'bg-teal-600 text-white hover:bg-teal-700 shadow-sm' : 
                              isDelivered ? 'bg-gray-800 text-white hover:bg-gray-900 shadow-sm' :
                              isCancelled ? 'bg-red-50 text-red-600 hover:bg-red-100' :
                              'bg-gray-100 text-gray-700 hover:bg-gray-200'
                            }`}
                          >
                            {isPendingPayment ? 'بررسی و پرداخت' : isShipped ? 'تأیید دریافت' : isDelivered ? 'جزئیات و امتیاز' : isCancelled ? 'مشاهده دلیل لغو' : 'نمایش جزئیات'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* ✅ مودال اصلی با منطق جدید برای فاکتورهای لغو شده */}
      {selectedGroup && !showRatingModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 relative">
          
          {/* مودال استاندارد (کمرنگ می‌شود اگر لغو شده باشد) */}
          <div className={`bg-white rounded-3xl w-full max-w-4xl h-[90vh] flex flex-col overflow-hidden shadow-2xl animate-fade-in-up transition-all duration-300 ${selectedGroup.status === 'cancelled' ? 'opacity-30 grayscale blur-[2px]' : ''}`}>
            
            <div className="bg-white px-5 py-3 border-b flex justify-between items-center z-10 shrink-0 shadow-sm">
              <div>
                <h3 className="font-bold text-lg text-gray-800">فاکتور خرید</h3>
                <div className="flex items-center gap-2 text-xs text-gray-600 font-mono mt-0.5">
                  <span className="bg-gray-100 px-2 py-0.5 rounded text-gray-800">کد: {selectedGroup.id.split('-')[0].toUpperCase()}</span>
                </div>
              </div>
              <button onClick={() => setSelectedGroup(null)} className="text-gray-500 hover:text-red-500 bg-gray-50 p-2 rounded-full transition-colors">
                <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            
            <div className="flex flex-col md:flex-row flex-grow overflow-y-auto md:overflow-hidden bg-gray-50">
              <div className="w-full md:w-2/3 p-4 md:p-6 md:overflow-y-auto space-y-4 shrink-0 md:shrink">
                
                {removeError && (
                  <div className="bg-red-100 border border-red-400 text-red-700 px-4 py-3 rounded-xl relative mb-4" role="alert">
                    <strong className="font-bold">خطا: </strong>
                    <span className="block sm:inline">{removeError}</span>
                  </div>
                )}

                {selectedGroup.orders.map((order: any) => (
                  <div key={order.id} className="bg-white border border-gray-200 rounded-2xl overflow-hidden shadow-sm">
                    <div className="bg-gray-50 px-4 py-3 border-b border-gray-200 flex items-center justify-between">
                      <span className="font-bold text-gray-800 text-sm">{order.stores?.name}</span>
                    </div>
                    <div className="divide-y divide-gray-100">
                      {order.order_items.map((item: any) => {
                        const isOutOfStock = item.item_status === 'out_of_stock';
                        const isRemovedByCustomer = item.item_status === 'removed_by_customer';
                        const isUnavailable = isOutOfStock || isRemovedByCustomer;

                        return (
                          <div key={item.id} className={`p-4 flex gap-4 ${isUnavailable ? 'bg-red-50/30' : ''}`}>
                            
                            <div className="w-16 h-16 bg-gray-100 rounded-lg overflow-hidden shrink-0 border border-gray-200">
                              {item.products?.image_url ? (
                                <img src={item.products.image_url} alt={item.product_title} className={`w-full h-full object-cover ${isUnavailable ? 'grayscale opacity-50' : ''}`} />
                              ) : (
                                <svg xmlns="http://www.w3.org/2000/svg" className="h-6 w-6 m-auto mt-5 text-gray-400" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
                              )}
                            </div>

                            <div className="flex-grow">
                              <h4 className={`font-bold text-sm ${isUnavailable ? 'text-red-500 line-through' : 'text-gray-800'}`}>{item.product_title}</h4>
                              
                              {isOutOfStock && (
                                <span className="text-[10px] text-red-600 bg-red-50 px-2 py-0.5 rounded mt-1 inline-block">حذف به دلیل نبود موجودی</span>
                              )}
                              {isRemovedByCustomer && (
                                <span className="text-[10px] text-red-600 bg-red-50 px-2 py-0.5 rounded mt-1 inline-block">حذف به دلیل تغییر قیمت</span>
                              )}

                              {item.price_changed && item.item_status === 'available' && (
                                <div className="mt-2 bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700">
                                  <p className="font-bold mb-1">قیمت این محصول توسط ادمین تغییر کرده است.</p>
                                  <p className="mb-2">قیمت قبلی: <del>{item.old_unit_price?.toLocaleString()}</del> | قیمت جدید: <strong className="text-red-800">{item.unit_price.toLocaleString()}</strong></p>
                                  <div className="flex gap-2">
                                    <button 
                                      onClick={() => handleApprovePrice(item.id)} 
                                      disabled={processingItem === item.id}
                                      className="bg-green-600 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-green-700 transition-colors flex-1 md:flex-none"
                                    >
                                      {processingItem === item.id ? '...' : 'تایید قیمت جدید'}
                                    </button>
                                    <button 
                                      onClick={() => handleRemoveItem(item)} 
                                      disabled={processingItem === item.id}
                                      className="bg-red-600 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-red-700 transition-colors flex-1 md:flex-none"
                                    >
                                      {processingItem === item.id ? '...' : 'حذف از فاکتور'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>

                            <div className="flex flex-col items-end justify-between shrink-0">
                              <span className={`font-bold text-sm ${isUnavailable ? 'text-gray-400 line-through' : 'text-gray-800'}`}>{item.total_price.toLocaleString()}</span>
                              <span className="text-xs text-gray-500">{item.quantity} عدد</span>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                ))}
              </div>

              <div className="w-full md:w-1/3 bg-white border-t md:border-t-0 md:border-r border-gray-200 p-6 flex flex-col justify-between shrink-0 shadow-[-4px_0_15px_-3px_rgba(0,0,0,0.05)] md:overflow-y-auto">
                <div>
                  <h4 className="font-bold text-gray-800 text-lg mb-4 border-b pb-3">خلاصه پرداخت</h4>
                  <div className="space-y-4">
                    <div className="flex justify-between text-sm text-gray-700">
                      <span>مبلغ کالاها:</span>
                      <span className="font-bold text-gray-800">{pureProductsTotal.toLocaleString()}</span>
                    </div>
                    {totalShippingCost > 0 && (
                      <div className="flex justify-between text-sm text-gray-700">
                        <span>هزینه ارسال:</span>
                        <span className="font-bold text-orange-600">{totalShippingCost.toLocaleString()}</span>
                      </div>
                    )}
                    {deductedAmount > 0 && (
                      <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700">
                        مبلغ {deductedAmount.toLocaleString()} تومان بابت ناموجودی یا حذف کسر شد.
                      </div>
                    )}
                  </div>
                </div>
                <div className="pt-6 border-t border-gray-200 mt-6">
                  <div className="flex justify-between items-center mb-6">
                    <span className="font-bold text-gray-800">مبلغ کل:</span>
                    <span className="font-black text-2xl text-indigo-600">{finalTotal.toLocaleString()} <span className="text-xs font-normal text-gray-600">تومان</span></span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ✅ مودال هشدار برای فاکتورهای لغو شده */}
          {selectedGroup.status === 'cancelled' && (
            <div className="absolute inset-0 z-[120] flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl p-8 max-w-md w-full shadow-2xl text-center border-t-8 border-red-500 animate-fade-in-up">
                <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-6">
                  <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10 text-red-600" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                </div>
                <h2 className="text-2xl font-bold text-gray-800 mb-3">فاکتور شما لغو شد</h2>
                <p className="text-gray-600 mb-8 leading-relaxed">
                  متأسفانه تمام محصولات انتخابی شما در این فاکتور توسط فروشنده ناموجود شده یا توسط خودتان حذف شده‌اند. به همین دلیل این فاکتور به طور کامل لغو شده است و نیازی به پرداخت هزینه ارسال نیست.
                </p>
                <button 
                  onClick={() => setSelectedGroup(null)} 
                  className="w-full bg-gray-800 text-white py-4 rounded-xl font-bold hover:bg-gray-900 transition-colors shadow-md"
                >
                  متوجه شدم
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* مودال امتیازدهی به پیک (بدون تغییر) */}
      {showRatingModal && selectedGroup && (
         // ... کدهای قبلی مودال امتیازدهی ...
         <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4">
            {/* کدهای مودال امتیازدهی را همانطور که بود قرار دهید */}
         </div>
      )}
      
      <style jsx global>{`
        @keyframes fadeInUp { from { opacity: 0; transform: translateY(20px); } to { opacity: 1; transform: translateY(0); } }
        .animate-fade-in-up { animation: fadeInUp 0.3s ease-out forwards; }
      `}</style>
    </div>
  )
}