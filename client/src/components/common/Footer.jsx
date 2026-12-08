import GreenLeafLogo from "./GreenLeafLogo.jsx";
import "./Footer.css";

const copyrightYear = new Date().getFullYear();

export default function Footer() {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <div className="site-footer__intro">
          <a href="/" className="site-footer__brand" aria-label="GreenLeaf home">
            <GreenLeafLogo variant="dark" className="site-footer__logo" />
          </a>
          <p>Find plants and essentials for a greener home.</p>
          <a className="site-footer__shop-link" href="/shop">
            Explore the shop <span aria-hidden="true">↗</span>
          </a>
        </div>

        <nav className="site-footer__nav" aria-label="Footer navigation">
          <div>
            <h2>Explore</h2>
            <a href="/">Home</a>
            <a href="/shop">Shop all</a>
            <a href="/#categories">Categories</a>
          </div>
          <div>
            <h2>Your account</h2>
            <a href="/profile">My account</a>
            <a href="/orders">My orders</a>
            <a href="/wishlist">Wishlist</a>
          </div>
        </nav>
      </div>
      <div className="site-footer__bottom">
        <span>© {copyrightYear} GreenLeaf</span>
        <span>Made for a greener home <span aria-hidden="true">✳</span></span>
      </div>
    </footer>
  );
}
