
      {/* Menu QR modal */}
      {menuQr && (
        <MenuQrModal
          label={menuQr.label}
          url={menuQr.url}
          onClose={() => setMenuQr(null)}
        />
      )}

