// ... کدهای بالای فایل ...
  const handleApproveAndSend = async (group: any[]) => {
    // ✅ ۱. اعتبارسنجی قیمت‌ها
    for (const order of group) {
      for (const item of order.order_items) {
        if (item.item_status === 'available' && editedPrices[item.id] !== undefined) {
          const priceStr = editedPrices[item.id];
          const parsedPrice = parsePrice(priceStr);
          
          if (!priceStr || priceStr.trim() === '' || parsedPrice <= 0) {
            alert('خطا: قیمت جدید محصول نمی‌تواند خالی یا صفر باشد. لطفاً قیمت را درست وارد کنید.');
            return;
          }
        }
      }
    }

    if (!confirm('آیا از تایید موجودی و ارسال فاکتور برای پرداخت مطمئن هستید؟')) return
    
    try {
      for (const order of group) {
        let newSubtotal = 0
        for (const item of order.order_items) {
          if (item.item_status === 'available') {
            const finalPriceStr = editedPrices[item.id] !== undefined ? editedPrices[item.id] : String(item.unit_price)
            const finalUnitPrice = parsePrice(finalPriceStr)
            const priceChanged = finalUnitPrice !== item.unit_price;
            const newTotalPrice = finalUnitPrice * item.quantity;
            
            newSubtotal += newTotalPrice;

            await supabase.from('order_items').update({ 
              unit_price: finalUnitPrice,
              total_price: newTotalPrice,
              price_changed: priceChanged,
              old_unit_price: priceChanged ? item.unit_price : item.old_unit_price
            }).eq('id', item.id)

            if (priceChanged) {
              await supabase.from('products').update({ price: finalUnitPrice, discount_price: null }).eq('id', item.product_id)
            }
          } else if (item.item_status === 'out_of_stock') {
            await supabase.from('order_items').update({ item_status: 'out_of_stock' }).eq('id', item.id)
            await supabase.from('products').update({ stock: 0 }).eq('id', item.product_id)
          } else if (item.item_status === 'removed_by_customer') {
            await supabase.from('order_items').update({ item_status: 'removed_by_customer' }).eq('id', item.id)
          }
        }
        
        // ✅ بررسی حالت خالی شدن فاکتور
        if (newSubtotal === 0) {
          await supabase.from('orders').update({
            subtotal: 0, 
            total_amount: 0, 
            commission_rate: 0,
            commission_amount: 0, 
            seller_net_amount: 0,
            shipping_cost: 0,
            status: 'cancelled' // لغو کل فاکتور
          }).eq('id', order.id)
        } else {
          const newCommissionAmount = calculateCommission(newSubtotal);
          const newSellerNetAmount = newSubtotal - newCommissionAmount;
          const newTotal = newSubtotal + order.shipping_cost;
          const effectiveRate = newSubtotal > 0 ? (newCommissionAmount / newSubtotal) : 0;

          await supabase.from('orders').update({
            subtotal: newSubtotal, total_amount: newTotal, commission_rate: effectiveRate,
            commission_amount: newCommissionAmount, seller_net_amount: newSellerNetAmount,
            status: 'pending_payment'
          }).eq('id', order.id)
        }
      }
      alert('فاکتور با موفقیت تایید شد. تغییرات قیمت و موجودی در غرفه نیز اعمال گردید.')
      setSelectedGroup(null)
      setEditedPrices({})
      fetchData()
    } catch (error: any) {
      alert(`خطا در تایید: ${error.message}`)
    }
  }
// ... بقیه کدها ...