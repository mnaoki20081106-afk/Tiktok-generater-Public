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
// options.armSelector を渡すと「即リダイレクト」をやめ、その要素(メディア領域の
// 最上端)がビューポート上端を抜けるまではスクロールを自由にさせ、抜けてから初めて
// スクロールで発火する。ファイル共有風(本家の中身を取得して見せる)モード向け。
// 目印要素が見つからない場合は従来どおり即時発火にフォールバックし、ユーザーを
// スクロールできないページに閉じ込めない。
export function scrollRedirectScript(destination: string, options: { armSelector?: string } = {}): string {
  const arm = options.armSelector ? JSON.stringify(options.armSelector) : 'null';
  return `<script>(function(){
    var done=false;
    var ARM=${arm};
    function armed(){
      if(!ARM)return true;
      var el=document.querySelector(ARM);
      if(!el)return true;
      return el.getBoundingClientRect().top<=0;
    }
    function go(){
      if(done||!armed())return;done=true;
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
