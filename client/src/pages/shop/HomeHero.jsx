import React from "react";
import { HOME_HERO_IMAGE } from "../../config/cloudinaryAssets.js";

export default function HomeHero() {
  return (
    <section className="gl-home-hero">
      <div className="gl-hero-card">
        <picture>
          <source
            media={HOME_HERO_IMAGE.mobileMedia}
            srcSet={HOME_HERO_IMAGE.mobile}
          />
          <img
            className="gl-hero-photo"
            src={HOME_HERO_IMAGE.desktop}
            alt=""
            fetchPriority="high"
          />
        </picture>
        <div className="gl-hero-overlay" />
        <div className="gl-hero-content">
          <div className="gl-hero-pill">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 10v-5" />
              <path d="M9 7a3 3 0 0 1 6 0" />
              <path d="M5 10h14" />
              <path d="M6.5 10l1.3 9.1a2 2 0 0 0 2 1.7h4.4a2 2 0 0 0 2-1.7l1.3-9.1" />
            </svg>
            <span>PLANTS FOR YOUR HOME</span>
          </div>
          <h1 className="gl-hero-title">
            Bring a little green <br />
            <em>into your home.</em>
          </h1>

          <p className="gl-hero-desc">
            Explore plants and find your favorites for your home.
          </p>

          <div className="gl-hero-actions">
            <a href="/shop" className="gl-hero-btn-primary">
              <span>Shop All Plants</span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ width: "16px", height: "16px" }}
                aria-hidden="true"
              >
                <line x1="5" y1="12" x2="19" y2="12" />
                <polyline points="12 5 19 12 12 19" />
              </svg>
            </a>

            <a href="#categories" className="gl-hero-btn-secondary">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ width: "16px", height: "16px" }}
                aria-hidden="true"
              >
                <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
                <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
              </svg>
              <span>Browse Categories</span>
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
