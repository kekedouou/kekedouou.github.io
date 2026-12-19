"use strict";
(() => {
  const $ = s => document.querySelector(s);
  const $$ = s => [...document.querySelectorAll(s)];
  const frameRate = 60;
  // Each work is a full, independent local MP4. Frame numbers are local and zero-based.
  const films = {
    reel: {title:'写实游戏特效合辑',start:0,end:1975},
    hammer: {
      title:'焰弧重击',start:0,end:676, focus:'从挥击到落地',
      frames:[
        [189,'横扫','火焰沿锤头的轨迹向前铺开，弧线末端散成红色余烬。'],
        [368,'重击','空中的火弧接上地面的亮环，飞溅的火星把视线引向落点。'],
        [477,'爆发','火焰从一圈贴地的亮光中升起，向上扭转成束。角色留在画面右侧。']
      ]},
    arrow: {
      title:'凝光连射',start:0,end:750, focus:'两种发射节奏',
      frames:[
        [234,'连射','上一箭在目标处炸开，下一箭还在途中，弓前又亮起一道白光。','arrow-rapid.png'],
        [488,'蓄力','蓝光聚在弓前，细小的光点向外飘散，脚下的冷色反光也随之亮起。','arrow-charge.png'],
        [531,'释放','箭光飞向右上方，弓前还留着圆形亮边，起点和飞行方向同时可见。']
      ]},
    storm: {
      title:'雷霆降临',start:0,end:431, focus:'让落雷照出空间',
      frames:[
        [117,'起光','紫光先在左侧角色附近聚起，右侧目标仍在暗处。'],
        [208,'落雷','一道亮白电弧折向目标，细小的分叉伸向四周，勾出被击中的轮廓。'],
        [277,'扩散','电弧沿亮环向外张开，石地上的反光一直延伸到前景。']
      ]}
  };
  const order = ['hammer','arrow','storm'];
  const icon = id => '<svg aria-hidden="true"><use href="#'+ id +'"/></svg>';
  const two = n => String(n).padStart(2,'0');
  const clock = seconds => two(Math.floor(seconds/60))+':'+two(Math.floor(seconds)%60);
  const localTime = f => two(Math.floor(f/60))+'.'+two(Math.floor(f%60*100/60));
  const video=$('video'), screen=$('#screen'), box=$('.videobox');
  const notes=$('#notes'), scrub=$('#scrub'), rate=$('#rate'), toggle=$('#toggle');
  const center=$('.glassPlay'), error=$('.fallback'), full=$('#full');
  let blocked=false, cover=0, current='reel', film=films.reel, ended=false, pendingFrame=null;
  let dragging=false, shouldResume=false, timeout=0, requestId=0, startTicket=0;
  let reelMuted=video.muted;
  const walls=$$('.wall');
  function stepCover(step){
    cover=(cover+walls.length+step)%walls.length;
    walls.forEach((el,i)=>el.classList.toggle('chosen',i===cover));
    $('.covername').textContent=films[walls[cover].dataset.cover].title;
  }
  $('#prev').onclick=()=>stepCover(-1);
  $('#nextCover').onclick=()=>stepCover(1);

  function display(dialog){
    if(!dialog.open) dialog.showModal();
    dialog.scrollTop=0;
    dialog.querySelector('[data-close]').focus({preventScroll:true});
  }
  $$('[data-close]').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));
  $$('dialog').forEach(d=>d.addEventListener('click',e=>{
    const r=d.getBoundingClientRect();
    if(e.target===d && (e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close();
  }));
  function buildNotes(){
    const isAll=current==='reel';
    const title=isAll?'独立作品':film.focus;
    const info=isAll?'选择作品，播放独立原片':'选择关键帧回看';
    let html='<div class="noteTitle"><h3>'+title+'</h3><span>'+info+'</span></div><div class="cuts">';
    if(isAll){
      for(const k of order){
        const f=films[k];
        html+='<button class="cut" data-film="'+k+'"><span class="poster"><img alt="" src="assets/'+k+'.webp"></span><b><time>'+clock(Math.round(f.end/60))+'</time>'+f.title+'</b><small>'+f.focus+'</small></button>';
      }
    }else{
      film.frames.forEach(([frame,label,text,image],i)=>{
        const src=image||current+'-'+i+'.webp';
        html+='<button class="cut" data-frame="'+frame+'" aria-pressed="false"><img src="assets/'+src+'" alt=""><b><time>'+localTime(frame-film.start)+' s</time>'+label+'</b><small>'+text+'</small></button>';
      });
    }
    html+='</div>';
    if(!isAll){
      const next=order[(order.indexOf(current)+1)%3];
      html+='<div class="following"><button data-film="reel">'+icon('play')+'播放合辑</button><button data-film="'+next+'">下一件　'+films[next].title+icon('arrow')+'</button></div>';
    }
    notes.innerHTML=html;
  }
  notes.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    if(b.dataset.film){watch(b.dataset.film);return}
    if(b.dataset.frame){
      pause();
      setFrame(Number(b.dataset.frame));
      if(box.getBoundingClientRect().top < $('.screenBar').getBoundingClientRect().bottom-1)screen.scrollTo({top:0,behavior:'instant'});
    }
  });
  function buttonState(button,id,label){
    button.querySelector('use').setAttribute('href','#'+id);
    button.setAttribute('aria-label',label);
    button.title=label;
  }
  function frameNow(){
    if(pendingFrame!==null)return pendingFrame;
    return Math.min(film.end-1,Math.max(film.start,Math.floor(video.currentTime*frameRate+.00001)));
  }
  function paint(){
    const i=frameNow()-film.start, count=film.end-film.start;
    scrub.value=i;
    scrub.style.setProperty('--progress',(100*i/(count-1))+'%');
    const label=ended?clock(Math.round(count/60)):clock(i/60)+(video.paused?'.'+two(Math.floor((i%60)*100/60)):'');
    $('#timestamp').textContent=label+' / '+clock(Math.round(count/60));
    scrub.setAttribute('aria-valuetext',localTime(i)+' 秒，第 '+(i+1)+' 帧');
    if(video.paused)$$('[data-frame]').forEach(el=>el.setAttribute('aria-pressed',Number(el.dataset.frame)===i+film.start));
  }
  function state(){
    const off=video.paused;
    buttonState(toggle,off?'play':'pause',off?(ended?'重播':'播放'):'暂停');
    center.hidden=(!blocked&&!ended)||!off||!error.hidden||dragging||!screen.open;
    center.setAttribute('aria-label',ended?'重播':'继续播放');
    if(off)box.classList.remove('idle');
    else $$('[data-frame]').forEach(el=>el.setAttribute('aria-pressed','false'));
    paint();
  }
  function setFrame(i){
    blocked=ended=false;
    center.hidden=true;
    pendingFrame=Math.min(film.end-1,Math.max(film.start,Math.round(i)));
    if(video.readyState>=1)video.currentTime=(pendingFrame+.08)/frameRate;
    if(video.paused)buttonState(toggle,'play','播放');
    paint();
  }
  function pause(){
    startTicket++;
    video.pause();
    cancelAnimationFrame(requestId);
    state();
  }
  function stopEnd(){
    if(ended)return;
    pause();
    const finalFrame=film.end-1;
    setFrame(finalFrame);
    ended=true;state();
  }
  function update(){
    if(!screen.open||video.paused)return;
    if(!video.seeking && video.currentTime>=(film.end-.3)/frameRate){stopEnd();return}
    paint();
    requestId=requestAnimationFrame(update);
  }
  async function play(){
    if(ended || frameNow()>=film.end-1)setFrame(film.start);
    if(!screen.open)return;
    blocked=false;
    const ticket=++startTicket;
    try{
      await video.play();
      if(ticket!==startTicket||!screen.open)return;
      cancelAnimationFrame(requestId);update();state();
    }catch(e){
      if(ticket!==startTicket||e.name==='AbortError')return;
      blocked=e.name==='NotAllowedError';
      error.hidden=blocked;
      state();
    }
  }
  function watch(key){
    pause();
    if(current==='reel')reelMuted=video.muted;
    current=key;film=films[key];blocked=ended=false;center.hidden=true;dragging=false;shouldResume=false;
    $('#screenTitle').textContent=film.title;
    scrub.max=film.end-film.start-1;
    rate.value='1';video.playbackRate=1;
    error.hidden=true;buildNotes();display(screen);
    pendingFrame=film.start;
    $('#timestamp').textContent='00:00 / '+clock(Math.round((film.end-film.start)/60));
    const src='assets/'+key+'.mp4';
    $('.fallback a').setAttribute('href',src);
    // Standalone clips have no audio. Keep the reel's sound preference separate.
    video.muted=key==='reel'?reelMuted:true;
    $('#mute').hidden=key!=='reel';
    video.setAttribute('aria-label',film.title);
    if(video.getAttribute('src')!==src||video.error){
      video.src=src;
    }else setFrame(film.start);
    play();
  }
  video.onloadedmetadata=()=>{
    if(!screen.open)return;
    if(pendingFrame>0)setFrame(pendingFrame);
    else {pendingFrame=null;paint()}
  };
  video.onseeked=()=>{
    if(!screen.open)return;
    if(!video.seeking)pendingFrame=null;
    paint();
  };
  video.onerror=()=>{error.hidden=false;state()};
  video.onplay=state;
  video.onpause=state;
  video.ontimeupdate=()=>{
    if(!screen.open||video.seeking)return;
    if(video.currentTime>=film.end/60&&!video.paused)stopEnd();
    else if(video.paused)paint();
  };
  video.onended=stopEnd;
  video.onvolumechange=()=>buttonState($('#mute'),video.muted?'muted':'sound',video.muted?'取消静音':'静音');
  const togglePlay=()=>video.paused?play():pause();
  toggle.onclick=video.onclick=center.onclick=togglePlay;
  $('#mute').onclick=()=>video.muted=!video.muted;
  rate.onchange=()=>video.playbackRate=Number(rate.value);
  function step(n){pause();setFrame(frameNow()+n);state()}
  $('#frameBack').onclick=()=>step(-1);
  $('#frameNext').onclick=()=>step(1);
  scrub.addEventListener('pointerdown',()=>{
    dragging=true;shouldResume=!video.paused;pause();
  });
  scrub.oninput=()=>setFrame(film.start+Number(scrub.value));
  function release(){
    if(!dragging)return;
    dragging=false;
    if(shouldResume)play();else state();
    shouldResume=false;
  }
  window.addEventListener('pointerup',release);
  window.addEventListener('pointercancel',release);
  async function zoom(){
    try{
      if(box.classList.contains('maximized')){box.classList.remove('maximized');buttonState(full,'expand','全屏');return}
      if(document.fullscreenElement)await document.exitFullscreen();
      else if(box.requestFullscreen) await box.requestFullscreen();
      else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
      else throw Error('inline');
    }catch{
      box.classList.toggle('maximized');
      buttonState(full,box.classList.contains('maximized')?'reduce':'expand',box.classList.contains('maximized')?'退出大屏':'大屏');
    }
  }
  full.onclick=zoom;
  function showTools(){
    clearTimeout(timeout);
    box.classList.remove('idle');
    if(document.fullscreenElement===box)timeout=setTimeout(()=>{
      if(!video.paused){box.classList.add('idle');if(document.activeElement===full)full.blur()}
    },2500);
  }
  box.addEventListener('pointermove',showTools);
  document.addEventListener('fullscreenchange',()=>{
    buttonState(full,document.fullscreenElement?'reduce':'expand',document.fullscreenElement?'退出全屏':'全屏');
    showTools();
  });
  screen.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&box.classList.contains('maximized')){
      e.preventDefault();zoom();return;
    }
    if(e.target.matches('input,select')||e.altKey||e.ctrlKey||e.metaKey)return;
    if(e.code==='Space' && (e.target===screen.querySelector('[data-close]')||!e.target.closest('button')||e.target.closest('[data-frame]')))togglePlay();
    else if(e.key==='ArrowRight')step(1);
    else if(e.key==='ArrowLeft')step(-1);
    else if(e.key.toLowerCase()==='k')togglePlay();
    else if(e.key.toLowerCase()==='f')zoom();
    else return;
    e.preventDefault();
  });
  screen.addEventListener('cancel',e=>{
    if(!box.classList.contains('maximized'))return;
    e.preventDefault();
    zoom();
  });
  screen.onclose=()=>{
    // Ignore the preceding close event if a new clip is already open.
    if(screen.open)return;
    pause();clearTimeout(timeout);dragging=shouldResume=false;
    box.classList.remove('maximized','idle');
    buttonState(full,'expand','全屏');
    if(document.fullscreenElement===box)document.exitFullscreen().catch(()=>{});
  };
  $$('[data-watch]').forEach(b=>b.onclick=()=>watch(b.dataset.watch));
  $$('button[aria-label]').forEach(b=>b.title=b.getAttribute('aria-label'));
})();
