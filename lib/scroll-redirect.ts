// 公開ページを「スクロール/スワイプ/フリックした瞬間に遷移先へリダイレクト」させる
// 共通スクリプト。ニュース風・ファイル共有風など、本文/一覧をスクロールして見る
// 体裁のモードで使う。
//
// ページが実際に何pxスクロールしたかではなく、指そのものの移動量(clientY)で
// 判定するのが肝。パッと弾く短い高速フリックはページがほとんど動かない(数px)
// ことがあり、スクロール量での判定では閾値に届かず反応しないため。指が数px
// 動いた時点でスワイプ/フリックとみなして発火する。純粋なタップ(ほぼ無移動)は
// 全画面の lc-tapall が拾うので、ここでは拾わなくてよい。scroll/wheel/touchend は
// 慣性スクロールやデスクトップ・キーボード操作の保険として残す。
// 遷移先はhttpsの招待リンクで、タッチ中のナビゲーションでも開ける。
//
// options.fireAtBottom を渡すと「即リダイレクト」をやめ、ページ最下層まで
// スクロールして初めて発火する。本家から取得した中身を最後まで見せて滞在時間を
// 稼ぐため(Xは滞在時間の長いリンクを高評価するので、作り込んだ中身は見せきる)。
// ファイル共有風(gofileライブ描画)モード向け。タップ(全画面オーバーレイや
// 動画/ボタンの lc-go)での遷移は別途そのまま残る。
export function scrollRedirectScript(destination: string, options: { fireAtBottom?: boolean } = {}): string {
  const atBottom = options.fireAtBottom ? 'true' : 'false';
  return `<script>(function(){
    var done=false;
    var AT_BOTTOM=${atBottom};
    function ready(){
      if(!AT_BOTTOM)return true;
      var doc=document.documentElement;
      var body=document.body;
      var scrolled=(window.scrollY||doc.scrollTop||0)+window.innerHeight;
      var full=Math.max(doc.scrollHeight||0, body?body.scrollHeight:0, doc.offsetHeight||0);
      return scrolled>=full-2;
    }
    function go(){
      if(done||!ready())return;done=true;
      var el=document.querySelector('a.lc-go');
      var href=(el&&el.getAttribute('href'))||${JSON.stringify(destination)};
      try{window.location.href=href}catch(e){}
    }
    var y0=null;
    window.addEventListener('touchstart',function(e){y0=e.touches&&e.touches[0]?e.touches[0].clientY:null;},{passive:true});
    window.addEventListener('touchmove',function(e){
      if(y0===null)return;
      var t=e.touches&&e.touches[0];if(!t)return;
      if(Math.abs(t.clientY-y0)>6)go();
    },{passive:true});
    var sy=window.scrollY||document.documentElement.scrollTop||0;
    function dy(){return Math.abs((window.scrollY||document.documentElement.scrollTop||0)-sy);}
    window.addEventListener('scroll',function(){if(dy()>6)go();},{passive:true});
    window.addEventListener('touchend',function(){if(dy()>4)go();},{passive:true});
    window.addEventListener('wheel',function(){go();},{passive:true});
  })();</script>`;
}
