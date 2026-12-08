<?php
/* A WPCode (Insert Headers and Footers) aktív kódrészletei, eval nélkül (2026-12-08).
   A tárhely letiltotta a PHP eval-t (DISEVAL), amivel a WPCode a PHP-kódrészletet futtatta → az egész oldal 500-as hibát adott;
   a WPCode bővítmény mappája ezért át lett nevezve (kikapcsolva). Az ott futó 5 kódrészlet ugyanígy itt fut:
   #7435 GTM (header), #7436 GTM (body), #9116 Főoldal design javítások (CSS), #6453 kép előtöltés a főoldalon, #6344 Open Graph URL.
   Ha a WPCode-ot visszakapcsolják, ezt a fájlt törölni kell (különben dupla GTM). */
if (!defined('ABSPATH')) { exit; }
if (defined('WPCODE_VERSION') || class_exists('WPCode')) { return; } /* ha a WPCode újra fut, ez nem kell */

/* #6344 Open Graph URL = a valódi oldalcím (Yoast) */
add_filter('wpseo_opengraph_url', function ($url) { return get_site_url() . ($_SERVER['REQUEST_URI'] ?? '/'); }, 10, 1);

add_action('wp_head', function () {
	if (is_admin()) { return; }
	if (is_front_page()) { echo '<link rel="preload" as="image" fetchpriority="high" href="https://eventcrazy.hu/wp-content/uploads/2024/06/eventcrazy_mobile_bg-1.jpg">' . "\n"; } /* #6453 */
	?>
<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-PB8GVK9N');</script>
<!-- End Google Tag Manager -->
<style id="cp-wpcode-css">
/* Főoldal – "Akik már bizalmat szavaztak" szekció */
.elementor-element-176fbaf0 > .elementor-widget-wrap{
  border:1px solid rgba(120,150,255,.45)!important;
  border-radius:20px!important;
  background:linear-gradient(160deg,rgba(20,16,90,.6) 0%,rgba(10,10,60,.35) 100%)!important;
  box-shadow:0 0 30px rgba(80,110,255,.2)!important;
}
.elementor-element-47af7a83{display:none!important;}
.elementor-element-799febbb .elementor-widget-image img{
  filter:brightness(0) invert(1)!important;
  opacity:.85!important;
  transition:opacity .25s,transform .25s;
}
.elementor-element-799febbb .elementor-widget-image img:hover{
  opacity:1!important;
  transform:scale(1.05);
}
@media (min-width:768px){
  .elementor-element-799febbb .elementor-widget-image img{
    width:120px!important;
    height:auto!important;
  }
}

/* Lap háttér – fehér sarkok ellen */
body{background-color:#050534!important;}
/* Lábléc logó tablet nézetben */
@media (min-width:768px) and (max-width:1024px){
  .elementor-3071 .elementor-element.elementor-element-04a3a51 img{width:35%!important;}
}
/* Mobil fejléc – ne lógjon ki a logó és a menü */
@media (max-width:767px){
  .elementor-90 .elementor-element.elementor-element-b13727f{margin-top:0!important;}
}
/* PageSpeed: Milk betűtípus font-display swap (felülírja az Elementor 'auto' értékét) */
@font-face{font-family:'Milk';font-style:normal;font-weight:normal;font-display:swap;src:url('https://eventcrazy.hu/wp-content/uploads/2024/05/LemonMilk.woff') format('woff');}
</style>
<?php
}, 1);

/* #7436 GTM (body) */
add_action('wp_body_open', function () { ?>
<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-PB8GVK9N"
height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->
<?php }, 1);
