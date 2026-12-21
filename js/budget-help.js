const toc = document.querySelector('.guide-toc');
const mobile = matchMedia('(max-width: 900px)');
const sync = () => { toc.open = !mobile.matches; };
mobile.addEventListener('change', sync);
toc.addEventListener('click', event => {
  if (mobile.matches && event.target.closest('a[href^="#"]')) toc.open = false;
});
sync();
