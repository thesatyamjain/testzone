import QRCode from 'qrcode';

export async function generateSvgQR(url) {
  return new Promise((resolve, reject) => {
    QRCode.toString(
      url,
      {
        type: 'svg',
        margin: 1,
        color: {
          dark: '#0F172A',
          light: '#FFFFFF',
        },
      },
      (err, svg) => {
        if (err) return reject(err);
        resolve(svg);
      }
    );
  });
}
