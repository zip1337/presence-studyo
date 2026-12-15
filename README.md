# Presence Stüdyo

Discord profilindeki kartı istediğin gibi ayarladığın küçük bir Windows uygulaması. Oynuyor, dinliyor, izliyor ya da yarışıyor: türü seç, yazıları ve resimleri gir, tek tıkla profilinde göster.

*A small Windows app for setting your own Discord Rich Presence. The interface is in Turkish. [English notes below.](#english)*

![Presence Stüdyo](docs/ekran.png)

## İndir

1. [Son sürümden](https://github.com/zip1337/presence-studyo/releases/latest) zip dosyasını indir ve bir klasöre çıkar.
2. `Presence Studyo.exe` dosyasını aç.

Program imzalı olmadığı için Windows ilk açılışta uyarı gösterebilir.

## Uygulama ID almak

Discord her kartı bir uygulamaya bağlar, bu yüzden kendi uygulamanı bir kez açman gerekiyor. Ücretsiz.

1. [Discord Developer Portal](https://discord.com/developers/applications)'da **New Application**'a bas ve bir ad ver. Bu ad kartta görünür.
2. **Application ID**'yi kopyalayıp programa yapıştır.

Discord şifren ya da token'ın gerekmez. Program bunları istemez.

## Neler ayarlanıyor

- Tür: oynuyor, dinliyor, izliyor, yarışıyor
- Görünen ad, iki satır yazı ve bu satırların bağlantıları
- Üye listesinde hangi yazının görüneceği
- Büyük ve küçük resim, üzerine gelince çıkan yazı, tıklayınca açılan adres
- Geçen süre, geri sayım ya da şarkı gibi ilerleyen süre çubuğu
- Parti kişi sayısı
- İki buton
- Katılma istekleri

Birden fazla kart kaydedebilir, birden fazla Discord hesabı açıksa hangisinde görüneceğini seçebilirsin.

## Kart görünmüyorsa

- Discord'un masaüstü uygulaması açık olmalı. Tarayıcıdaki Discord ile çalışmaz.
- Discord ayarlarında etkinlik paylaşımı açık olmalı.
- Kendi butonlarını sen göremezsin, başkaları görür.
- "Yayında" türü ve özel durum yazısı bu yolla ayarlanamıyor. Discord izin vermiyor.

## Ayarlar nerede

Kartların yalnızca kendi bilgisayarında, `%APPDATA%\Presence Studyo\ayarlar.json` dosyasında durur. Yedeklemek için bu dosyayı kopyalaman yeterli.

## Kaynaktan çalıştırmak

Node.js 22.12 ya da üstü gerekir.

```
npm install
npm start
```

`npm test` testleri, `npm run paketle` Windows paketini çalıştırır.

## English

Presence Stüdyo talks to the Discord desktop client over its local RPC connection. It supports the playing, listening, watching and competing types, custom name, clickable text and images, timers and progress bars, party size, two buttons and join requests.

Download the zip from [Releases](https://github.com/zip1337/presence-studyo/releases/latest), extract it and run `Presence Studyo.exe`. You need your own application ID from the [Discord Developer Portal](https://discord.com/developers/applications). It never asks for your password or token.

## Lisans

[MIT](LICENSE). Bricolage Grotesque yazı tipi [SIL Open Font License](ui/fonts/LICENSE.txt) ile dağıtılıyor. Discord ile resmi bir bağı yoktur.
