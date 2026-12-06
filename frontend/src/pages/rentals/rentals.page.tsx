import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'

type Customer = { id:string; name:string; document:string; type:string }
type Option = { categoryId:string; categoryName:string; name:string; available:number; dailyRate:number }
type Item = { categoryId:string; name:string; quantity:number }
type Installment = { dueDate:string; amountCents:number; paidOn:string|null }
const money = (cents:number) => (cents / 100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
type Preview = { days:number; totalCents:number; discountCents:number; installments:Installment[]; customer:{name:string}; pickupDate:string; returnDate:string; items:Array<Item & {available:number;dailyRate:number}> }

export function RentalsPage() {
 const client=useQueryClient()
 const options=useQuery({queryKey:['rental-options'],queryFn:()=>api.get<{customers:Customer[];equipments:Option[];promotions:{id:string;name:string}[]}>('/rentals/options')})
 const rentals=useQuery({queryKey:['rentals'],queryFn:()=>api.get<Array<Record<string,unknown>>>('/rentals')})
 const [customerId,setCustomerId]=useState('');const [pickupDate,setPickupDate]=useState('');const [returnDate,setReturnDate]=useState('')
 const [selected,setSelected]=useState('');const [quantity,setQuantity]=useState(1);const [items,setItems]=useState<Item[]>([])
 const [preview,setPreview]=useState<Preview|null>(null);const [error,setError]=useState('');const [busy,setBusy]=useState(false)
 const [promotionId,setPromotionId]=useState('')
 const [installments,setInstallments]=useState<Installment[]>([])
 const [success,setSuccess]=useState('')
 const addInstallment=()=>setInstallments(rows=>[...rows,{dueDate:returnDate,amountCents:0,paidOn:null}])
 const editInstallment=(index:number,change:Partial<Installment>)=>setInstallments(rows=>rows.map((row,i)=>i===index?{...row,...change}:row))
 const chosen=options.data?.equipments.find(x=>`${x.categoryId}|${x.name}`===selected)
 const reset=()=>{setCustomerId('');setPickupDate('');setReturnDate('');setItems([]);setPreview(null);setError('');setSuccess('');setPromotionId('');setInstallments([]);setSelected('');setQuantity(1)}
 const add=()=>{if(!chosen){setError('Selecione um equipamento.');return}if(!Number.isInteger(quantity)||quantity<1){setError('Informe uma quantidade inteira positiva.');return}
  const existing=items.find(x=>x.categoryId===chosen.categoryId&&x.name===chosen.name)
  if(existing){setError('Equipamento repetido. Ajuste a quantidade na linha existente.');return}
  setItems(old=>[...old,{categoryId:chosen.categoryId,name:chosen.name,quantity}]);setError('');setSelected('');setQuantity(1)
 }
 const payload={customerId,pickupDate,returnDate,items,promotionId:promotionId||null,installments}
 const showPreview=async()=>{setBusy(true);setError('');try{setPreview(await api.post<Preview>('/rentals/preview',payload))}catch(e){setError(e instanceof Error?e.message:'Não foi possível validar a locação.')}finally{setBusy(false)}}
 const confirm=async()=>{
  if (!preview) return
  setBusy(true)
  setError('')
  try {
   const receipt=await api.post<{message:string}>('/rentals',{...payload,expectedTotalCents:preview.totalCents})
   reset()
   setSuccess(receipt.message)
   await Promise.all(['rentals','rental-options','pending-returns','promotions','equipments'].map(
    key=>client.invalidateQueries({queryKey:[key]})
   ))
  } catch(e) {
   setError(e instanceof Error ? e.message : 'Não foi possível registrar a locação.')
  } finally {
   setBusy(false)
  }
 }
 return <section className="space-y-6 p-6">
  <div><h1 className="text-2xl font-bold">Registro de Locação de Equipamentos</h1><p className="text-sm text-slate-500">Registre a saída dos equipamentos para um cliente.</p></div>
  <div className="rounded-lg border bg-white p-5 text-slate-900 space-y-4">
   <h2 className="font-semibold">Nova locação</h2>
   <fieldset disabled={busy||Boolean(preview)} className="space-y-4">
   <div className="grid gap-3 md:grid-cols-3">
    <label className="text-sm">Cliente<select className="input mt-1" value={customerId} onChange={e=>{setCustomerId(e.target.value);setInstallments([]);setSuccess('')}}><option value="">Selecione um cliente</option>{(options.data?.customers??[]).map(c=><option key={c.id} value={c.id}>{c.name} — {c.document}</option>)}</select></label>
    <label className="text-sm">Data de retirada<input className="input mt-1" type="date" value={pickupDate} onChange={e=>setPickupDate(e.target.value)}/></label>
    <label className="text-sm">Devolução prevista<input className="input mt-1" type="date" value={returnDate} onChange={e=>setReturnDate(e.target.value)}/></label>
   </div>
   <div className="grid gap-3 md:grid-cols-[1fr_120px_auto] items-end">
    <label className="text-sm">Equipamento disponível<select className="input mt-1" value={selected} onChange={e=>setSelected(e.target.value)}><option value="">Selecione</option>{(options.data?.equipments??[]).map(x=><option key={`${x.categoryId}|${x.name}`} value={`${x.categoryId}|${x.name}`}>{x.categoryName} / {x.name} ({x.available} disponíveis)</option>)}</select></label>
    <label className="text-sm">Quantidade<input className="input mt-1" type="number" min="1" max={chosen?.available??1} value={quantity} onChange={e=>setQuantity(Number(e.target.value))}/></label>
    <button className="rounded bg-slate-700 px-4 py-2 text-white" type="button" onClick={add}>Adicionar</button>
   </div>
   <div className="overflow-x-auto rounded border"><table className="w-full text-sm"><thead className="bg-slate-100"><tr><th className="p-2 text-left">Equipamento</th><th className="p-2">Quantidade</th><th className="p-2">Ação</th></tr></thead><tbody>{items.map((item,i)=><tr className="border-t" key={`${item.categoryId}|${item.name}`}><td className="p-2">{item.name}</td><td className="p-2 text-center">{item.quantity}</td><td className="p-2 text-center"><button className="text-red-600" onClick={()=>setItems(old=>old.filter((_,n)=>n!==i))}>Remover</button></td></tr>)}{!items.length&&<tr><td className="p-3 text-slate-500" colSpan={3}>Nenhum equipamento adicionado.</td></tr>}</tbody></table></div>
   <label className="block text-sm">Pacote promocional
    <select className="input mt-1" value={promotionId} onChange={e=>setPromotionId(e.target.value)}>
     <option value="">Sem pacote</option>
     {options.data?.promotions.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
   </label>
   <p className="text-sm">{installments.length ? `Pagamento a prazo · ${installments.length} parcela(s)` : 'Pagamento à vista · baixa na confirmação'}</p>
   {options.data?.customers.find(c=>c.id===customerId)?.type==='PJ'&&<div className="space-y-2">
    {installments.map((row,i)=><div className="flex flex-wrap items-end gap-3" key={i}>
     <label className="text-sm">Parcela {i+1} · vencimento<input className="input" type="date" value={row.dueDate} onChange={e=>editInstallment(i,{dueDate:e.target.value})}/></label>
     <label className="text-sm">Valor (R$)<input className="input" type="number" min="0.01" step="0.01" defaultValue="" onChange={e=>editInstallment(i,{amountCents:Math.round(Number(e.target.value)*100)})}/></label>
     <label className="text-sm">Pago em (opcional)<input className="input" type="date" value={row.paidOn??''} onChange={e=>editInstallment(i,{paidOn:e.target.value||null})}/></label>
    </div>)}
    <button className="rounded border px-3 py-2" onClick={addInstallment}>Adicionar parcela</button>
    {installments.length>0&&<button className="ml-2 rounded border px-3 py-2" onClick={()=>setInstallments(rows=>rows.slice(0,-1))}>Remover última parcela</button>}
   </div>}
   </fieldset>
   {success&&<p role="status" className="text-green-700">{success}</p>}
   {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
   {!preview?<div className="flex justify-end gap-2"><button className="rounded border px-4 py-2" type="button" disabled={busy} onClick={reset}>Cancelar</button><button disabled={busy} className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50" type="button" onClick={()=>void showPreview()}>{busy?'Validando...':'Visualizar resumo'}</button></div>:<div className="rounded border border-blue-200 bg-blue-50 p-4 space-y-3"><h3 className="font-semibold">Resumo da locação</h3><p>Cliente: {preview.customer.name}</p><p>Retirada: {preview.pickupDate} · Devolução prevista: {preview.returnDate}</p>{preview.items.map(i=><p key={`${i.categoryId}|${i.name}`}>{i.name}: {i.quantity} unidade(s) · {i.available} disponível(is)</p>)}<p>{preview.days} diária(s) · Desconto {money(preview.discountCents)} · Total <strong>{money(preview.totalCents)}</strong></p>
   {preview.installments.map((row,i)=><p key={i}>Parcela {i+1} · {money(row.amountCents)} · Vencimento {row.dueDate} · {row.paidOn?`Pago em ${row.paidOn}`:'Em aberto'}</p>)}
   <div className="flex justify-end gap-2"><button disabled={busy} className="rounded border px-4 py-2" onClick={()=>setPreview(null)}>Voltar</button><button disabled={busy} className="rounded bg-green-700 px-4 py-2 text-white" onClick={()=>void confirm()}>{busy?'Registrando...':'Confirmar locação'}</button></div></div>}
  </div>
  <div className="rounded-lg border bg-white p-5 text-slate-900"><h2 className="mb-3 font-semibold">Histórico de locações</h2>{rentals.isLoading?<p>Carregando...</p>:rentals.isError?<p className="text-red-600">Não foi possível carregar o histórico.</p>:<div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-100"><tr><th className="p-2 text-left">Cliente</th><th className="p-2">Retirada</th><th className="p-2">Devolução prevista</th><th className="p-2">Itens</th><th className="p-2">Status</th></tr></thead><tbody>{(rentals.data??[]).map(r=><tr className="border-t" key={String(r.id)}><td className="p-2">{String(r.customerName)}</td><td className="p-2 text-center">{String(r.pickupDate)}</td><td className="p-2 text-center">{String(r.expectedReturnDate)}</td><td className="p-2 text-center">{String(r.itemCount)}</td><td className="p-2 text-center">{String(r.status)}</td></tr>)}</tbody></table></div>}</div>
 </section>
}
