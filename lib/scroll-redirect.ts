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
// options.fireAtBottom を渡すと「即リダイレクト」をやめ、スクロールで
// ページ最下層まで到達して初めて発火する。本家から取得した中身を最後まで見せて
// 滞在時間を稼ぐため(Xは滞在時間の長いリンクを高評価する)。ファイル共有風
// (gofileライブ描画)モード向け。タップ(全画面オーバーレイや動画/ボタンの
// lc-go)での遷移は別途そのまま残る。
//
// 「最下層」判定は、(1)スクロールする要素が window とは限らない(内側の
// overflowコンテナがスクロールする版面もある)ため capture で全要素のscrollを
// 監視して実際のスクローラを特定し、(2)iOSはURLバー開閉でビューポート高が動的に
// 変わりピッタリ最下層に噛み合わないため、下から一定マージン以内で「到達」とみなす。
export function scrollRedirectScript(destination: string, options: { fireAtBottom?: boolean } = {}): string {
  const atBottom = options.fireAtBottom ? 'true' : 'false';
  return `<script>(function(){
    var done=false;
    var AT_BOTTOM=${atBottom};
    var MARGIN=64;
    function go(){
      if(done)return;done=true;
      var el=document.querySelector('a.lc-go');
      var href=(el&&el.getAttribute('href'))||${JSON.stringify(destination)};
      try{window.location.href=href}catch(e){}
    }
    if(AT_BOTTOM){
      function scrollerOf(target){
        if(!target||target===document||target===window||target===document.documentElement||target===document.body){
          return document.scrollingElement||document.documentElement;
        }
        return target;
      }
      function nearBottom(sc){
        if(!sc)return false;
        return (sc.scrollTop+sc.clientHeight)>=(sc.scrollHeight-MARGIN);
      }
      function check(e){ if(nearBottom(scrollerOf(e&&e.target)))go(); }
      // scroll はバブルしないので capture で全要素ぶんを拾う(内側スクローラ対応)
      document.addEventListener('scroll',check,true);
      window.addEventListener('wheel',check,{passive:true});
      window.addEventListener('touchmove',check,{passive:true});
      window.addEventListener('touchend',check,{passive:true});
      return;
    }
    // 即時モード(ニュース等): 指の移動で即発火(従来どおり)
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
