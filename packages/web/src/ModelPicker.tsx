import {useEffect,useMemo,useRef,useState} from 'react';
import type {ModelInfo} from '@pi-webui/sdk';
import Icon from './Icon';
import {searchText} from './workbench-state';

const thinkingMeta: Record<string, {label: string; desc: string}> = {
  off: {label: '关闭思考', desc: '直接输出，响应最快'},
  minimal: {label: '极简', desc: '轻量校验与简短步骤'},
  low: {label: '低', desc: '基础推演，节省耗时'},
  medium: {label: '中', desc: '日常任务默认均衡'},
  high: {label: '高', desc: '复杂问题深度思考'},
  xhigh: {label: '极高', desc: '长链路架构与疑难排错'},
  max: {label: '极限', desc: '最大推理预算'},
};

type Props={models:ModelInfo[];value:string;favorites:string[];disabled?:boolean;label?:string;onSelect:(id:string)=>void;onFavorite:(id:string)=>void;onSettings?:()=>void};
export default function ModelPicker({models,value,favorites,disabled,label='选择模型',onSelect,onFavorite,onSettings}:Props){
  const [open,setOpen]=useState(false);const [query,setQuery]=useState('');const [all,setAll]=useState(false);const [dir,setDir]=useState<'up'|'down'>('up');const [activeIdx,setActiveIdx]=useState(0);
  const root=useRef<HTMLDivElement>(null);const trigger=useRef<HTMLButtonElement>(null);const search=useRef<HTMLInputElement>(null);const listRef=useRef<HTMLDivElement>(null);

  const selected=models.find(model=>model.qualifiedId===value);
  const visible=useMemo(()=>models
    .filter(model=>(all||model.available||model.qualifiedId===value||favorites.includes(model.qualifiedId))&&searchText(query,model.name+' '+model.provider+' '+model.id))
    .sort((a,b)=>Number(favorites.includes(b.qualifiedId))-Number(favorites.includes(a.qualifiedId))||a.provider.localeCompare(b.provider)||a.name.localeCompare(b.name))
    .slice(0,100),[models,all,value,favorites,query]);

  useEffect(()=>{
    if(!open)return;
    const rect=trigger.current?.getBoundingClientRect();
    if(rect){
      const spaceAbove=rect.top;
      const spaceBelow=window.innerHeight-rect.bottom;
      setDir(spaceAbove>=320||spaceAbove>=spaceBelow?'up':'down');
    }
    setActiveIdx(Math.max(0,visible.findIndex(m=>m.qualifiedId===value)));
    const raf=requestAnimationFrame(()=>search.current?.focus());
    const close=(e:MouseEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};
    document.addEventListener('mousedown',close);
    return()=>{cancelAnimationFrame(raf);document.removeEventListener('mousedown',close);};
  },[open]);

  useEffect(()=>{setActiveIdx(0);},[query,all]);
  useEffect(()=>{
    if(!open)return;
    listRef.current?.querySelector('[data-active=true]')?.scrollIntoView({block:'nearest'});
  },[activeIdx,open]);

  const pick=(id:string)=>{onSelect(id);setOpen(false);setQuery('');trigger.current?.focus();};

  return <div ref={root} className="composer-model-picker" onKeyDown={e=>{
    if(!open)return;
    if(e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current?.focus();}
    else if(e.key==='ArrowDown'){e.preventDefault();setActiveIdx(i=>Math.min(visible.length-1,i+1));}
    else if(e.key==='ArrowUp'){e.preventDefault();setActiveIdx(i=>Math.max(0,i-1));}
    else if(e.key==='Enter'&&visible[activeIdx]){e.preventDefault();pick(visible[activeIdx].qualifiedId);}
  }}>
    <button ref={trigger} type="button" className="model-picker-trigger" disabled={disabled} aria-haspopup="dialog" aria-expanded={open} aria-label={label} onClick={()=>setOpen(!open)}>
      <Icon name="spark" size={14}/><span>{selected?.name||value?.split('/').slice(1).join('/')||'默认模型'}</span><Icon name="down" size={11}/>
    </button>
    {open&&<section role="dialog" aria-label={label==='默认模型'?'选择默认模型':'选择会话模型'} className={`model-picker-popover dir-${dir}`}>
      <div className="model-picker-search"><Icon name="search" size={14}/><input ref={search} value={query} onChange={e=>setQuery(e.target.value)} placeholder="搜索模型或供应商…" aria-label="搜索会话模型"/></div>
      <div className="model-picker-heading"><span>{all?'全部模型':`已配置与收藏 (${visible.length})`}</span><button type="button" onClick={()=>setAll(!all)}>{all?'仅显示可用':'显示全部模型'}</button></div>
      <div ref={listRef} className="model-picker-list">
        {visible.map((model,idx)=><div key={model.qualifiedId} data-active={idx===activeIdx?'true':undefined} className={(model.qualifiedId===value?'selected ':'')+(idx===activeIdx?'is-highlighted':'')} onMouseEnter={()=>setActiveIdx(idx)}>
          <button type="button" onClick={()=>pick(model.qualifiedId)}>
            <span><strong>{model.name}</strong><small>{model.provider} · {model.contextWindow?Math.round(model.contextWindow/1000)+'k':'扩展模型'}{!model.available?' · 启动后校验':''}</small></span>
            {model.qualifiedId===value&&<Icon name="check" size={14}/>}
          </button>
          <button type="button" className={favorites.includes(model.qualifiedId)?'is-favorite':''} title={favorites.includes(model.qualifiedId)?'取消收藏':'收藏模型'} aria-label={(favorites.includes(model.qualifiedId)?'取消收藏模型：':'收藏模型：')+model.name} onClick={()=>onFavorite(model.qualifiedId)}><Icon name="star" size={14}/></button>
        </div>)}
        {!visible.length&&<p>暂无匹配的模型，可先在设置中配置供应商密钥。</p>}
      </div>
      {onSettings&&<button type="button" className="model-picker-settings" onClick={()=>{setOpen(false);onSettings();}}><Icon name="settings" size={14}/>管理模型与供应商认证<Icon name="chevron" size={13}/></button>}
    </section>}
  </div>;
}

export function ThinkingPicker({levels,value,disabled,onSelect}:{levels:string[];value:string;disabled?:boolean;onSelect:(level:string)=>void}){
  const [open,setOpen]=useState(false);const [dir,setDir]=useState<'up'|'down'>('up');
  const root=useRef<HTMLDivElement>(null);const trigger=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    if(!open)return;
    const rect=trigger.current?.getBoundingClientRect();
    if(rect){
      const spaceAbove=rect.top;
      const spaceBelow=window.innerHeight-rect.bottom;
      setDir(spaceAbove>=250||spaceAbove>=spaceBelow?'up':'down');
    }
    const close=(e:MouseEvent)=>{if(!root.current?.contains(e.target as Node))setOpen(false);};
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();setOpen(false);trigger.current?.focus();}};
    document.addEventListener('mousedown',close);document.addEventListener('keydown',onKey);
    return()=>{document.removeEventListener('mousedown',close);document.removeEventListener('keydown',onKey);};
  },[open]);

  const current=thinkingMeta[value]??{label:value||'默认',desc:''};
  return <div ref={root} className="thinking-picker-wrap">
    <button ref={trigger} type="button" className={`thinking-trigger ${value&&value!=='off'?'is-active':''}`} disabled={disabled} aria-expanded={open} aria-haspopup="listbox" title={`思考深度：${current.label} (Alt+T 切换)`} onClick={()=>setOpen(!open)}>
      <span className="thinking-pill-dot" aria-hidden="true"/>
      <span>{current.label}</span>
      <Icon name="down" size={11}/>
    </button>
    {open&&<div role="listbox" aria-label="选择思考深度" className={`thinking-popover dir-${dir}`}>
      <div className="thinking-popover-title">思考深度 <small>Alt+T</small></div>
      {levels.map(level=>{
        const meta=thinkingMeta[level]??{label:level,desc:''};
        const selected=level===value;
        return <button key={level} type="button" role="option" aria-selected={selected} className={selected?'selected':''} onClick={()=>{onSelect(level);setOpen(false);trigger.current?.focus();}}>
          <span><strong>{meta.label}</strong>{meta.desc&&<small>{meta.desc}</small>}</span>
          {selected&&<Icon name="check" size={13}/>}
        </button>;
      })}
    </div>}
  </div>;
}
