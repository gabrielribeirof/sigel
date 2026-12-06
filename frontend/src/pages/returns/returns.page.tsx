import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api/client'

type Pending = { id:string; pickupDate:string; expectedReturnDate:string; customerName:string; itemCount:number }
type Detail = { rental:Record<string,unknown>; items:Array<{equipmentId:string;code:string;name:string;categoryName:string}> }

export function ReturnsPage() {
 const client=useQueryClient()
 const pending=useQuery({queryKey:['pending-returns'],queryFn:()=>api.get<Pending[]>('/returns/pending')})
 const [selected,setSelected]=useState('');const [detail,setDetail]=useState<Detail|null>(null)
 const [actualReturnDate,setActualReturnDate]=useState('')
 const [conditions,setConditions]=useState<Record<string,'bom'|'danificado'>>({})
 const [review,setReview]=useState(false);const [error,setError]=useState('');const [busy,setBusy]=useState(false)
 const [success,setSuccess]=useState('')
 const assessed=Boolean(actualReturnDate && detail?.items.length && detail.items.every(item=>conditions[item.equipmentId]))
 const payload=()=>({actualReturnDate,items:detail?.items.map(item=>({equipmentId:item.equipmentId,condition:conditions[item.equipmentId]}))??[]})
 const open=async(id:string)=>{
  setBusy(true)
  setDetail(null)
  setSuccess('')
  setError('')
  setReview(false)
  setSelected(id)
  try {
   setDetail(await api.get<Detail>(`/returns/${id}`))
   setConditions({})
   setActualReturnDate(new Date().toLocaleDateString('en-CA'))
  } catch(e) {
   setError(e instanceof Error ? e.message : 'Não foi possível carregar a locação.')
   setSelected('')
  } finally {
   setBusy(false)
  }
 }
 const showReview=async()=>{
  if (!assessed) return
  setBusy(true)
  setError('')
  try {
   await api.post(`/returns/${selected}/preview`,payload())
   setReview(true)
  } catch(e) {
   setError(e instanceof Error ? e.message : 'Não foi possível validar a vistoria.')
  } finally {
   setBusy(false)
  }
 }
 const complete=async()=>{
  if (!detail || !assessed || !review) return
  setBusy(true)
  setError('')
  try {
   const receipt=await api.post<{message:string}>(`/returns/${selected}/complete`,payload())
   setSuccess(receipt.message)
   setDetail(null)
   setSelected('')
   setReview(false)
   await Promise.all(['pending-returns','rentals','rental-options','equipments'].map(
    key=>client.invalidateQueries({queryKey:[key]})
   ))
  } catch(e) {
   setError(e instanceof Error ? e.message : 'Não foi possível concluir a devolução.')
  } finally {
   setBusy(false)
  }
 }
 return <section className="space-y-6 p-6">
  <div><h1 className="text-2xl font-bold">Devolução e Vistoria de Equipamentos</h1><p className="text-sm text-slate-500">Confira os itens devolvidos e atualize sua condição no estoque.</p></div>
  <div className="rounded-lg border bg-white p-5 text-slate-900"><h2 className="mb-3 font-semibold">Locações pendentes de devolução</h2>{pending.isLoading?<p>Carregando...</p>:pending.isError?<p className="text-red-600">{pending.error instanceof Error ? pending.error.message : 'Não foi possível consultar as locações.'}</p>:<div className="space-y-2">{(pending.data??[]).map(r=><div className="flex flex-wrap items-center justify-between gap-3 rounded border p-3" key={r.id}><div><p className="font-medium">{r.customerName}</p><p className="text-sm text-slate-500">Retirada: {r.pickupDate} · Prevista: {r.expectedReturnDate} · {r.itemCount} equipamento(s)</p></div><button className="rounded bg-blue-700 px-3 py-2 text-white" disabled={busy} onClick={()=>void open(r.id)}>Vistoriar devolução</button></div>)}{!pending.data?.length&&<p className="text-sm text-slate-500">Não há locações pendentes.</p>}</div>}</div>
  {detail&&<div className="rounded-lg border bg-white p-5 text-slate-900 space-y-4">
   <h2 className="font-semibold">{review?'Resumo da devolução':'Conferência'} — {String(detail.rental.customerName)}</h2>
   <label className="block text-sm">Data real da devolução<input disabled={busy||review} className="input mt-1 max-w-xs" type="date" value={actualReturnDate} onChange={e=>setActualReturnDate(e.target.value)}/></label>
   <div className="space-y-3">{detail.items.map(item=><div className="grid gap-2 rounded border p-3 md:grid-cols-[1fr_220px] md:items-center" key={item.equipmentId}><div><p className="font-medium">{item.name}</p><p className="text-sm text-slate-500">{item.code} · {item.categoryName}</p></div><label className="text-sm">Estado de conservação{review?<p className="mt-1 font-medium">{conditions[item.equipmentId]==='danificado'?'Danificado — será enviado para manutenção':'Bom — voltará a ficar disponível'}</p>:<select disabled={busy} className="input mt-1" value={conditions[item.equipmentId]??''} onChange={e=>setConditions(old=>({...old,[item.equipmentId]:e.target.value as 'bom'|'danificado'}))}><option value="" disabled>Selecione o estado</option><option value="bom">Bom / disponível</option><option value="danificado">Danificado / manutenção</option></select>}</label></div>)}</div>
   <div className="flex justify-end gap-2"><button disabled={busy} className="rounded border px-4 py-2" onClick={()=>{if(review)setReview(false);else{setDetail(null);setSelected('')}}}>{review?'Voltar':'Cancelar'}</button>{review?<button disabled={busy} className="rounded bg-green-700 px-4 py-2 text-white" onClick={()=>void complete()}>{busy?'Concluindo...':'Confirmar recebimento'}</button>:<button disabled={busy||!assessed} className="disabled:opacity-50 rounded bg-blue-700 px-4 py-2 text-white" onClick={()=>void showReview()}>{busy?'Validando...':'Visualizar resumo'}</button>}</div>
  </div>}
  {success&&<p role="status" className="text-green-700">{success}</p>}
  {error&&<p role="alert" className="text-sm text-red-600">{error}</p>}
 </section>
}
