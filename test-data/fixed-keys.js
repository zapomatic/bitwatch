// Extended keys and reference addresses recorded from installed packages:
// bip32 4.0.0, bitcoinjs-lib 6.1.10, bs58check 4.0.0, tiny-secp256k1 2.2.5.
// Master keys are neutered fromSeed(Buffer.alloc(32, byte)) on the xpub versions.
// Do not rebuild this file from server/lib/bitcoin.js. The address strings are
// the reference package's output, and the keys are inputs shared by the tests
// and by scripts/generate-test-data.js.

export const masterPublic = {
  "1": "xpub661MyMwAqRbcEtUEgdXRTY6dJQG9fRgs7C5QomqETKMYBJVtSGpRqyHSmhWy8snovPd5oWZgQ14zUquxbxu7Z1umuXbN5VDpUL1QobD5xUY",
  "2": "xpub661MyMwAqRbcGFeMhhkrJL6Yj3YKQFNZQSM2BAvoMmhdjNKBh43n5v3c4YT5dFtjkirfhqQHMd22br7cHAQXAV8cZdicedZJkNweja4WWBK",
  "3": "xpub661MyMwAqRbcFNWTmtbxHaYsjddAazfBQ51wm61veSzW3z2N7s1U7M9epMGsedj3unJKhXBY2sxWpQutwrZnpFuWe2vVVvLig8nFT4nmG67",
  "7": "xpub661MyMwAqRbcGGqHpjDfDPszxy4WFjzmLv1XKVDJFvhrj87fdpmTKZKPehK497rKqpB6TCtYrF41TxqatQdF6te88TEhsrpPo4Nnp4hPeBz"
};

// Private serialization of master seed byte 1. Tests only check that it is refused.
export const masterPrivate1 = "xprv9s21ZrQH143K2QPmabzR6Q9tkNRfFxy1jy9p1PRctypZJWAjtjWBJAxxvQ3454vPpnUoLfGH8YP5KcHFX4Z5Jh7bYnFuBhxztHRy72yXmnC";

// masterPublic[1] derived one unhardened step at index 7, then neutered.
export const master1Child7 = "xpub68Sk9CDvNZ8m8mn5HMBaWqgV1iuiYtSaosWirfjG1DCVzhQAPLTMuN9wGVz955YaA4VbTZCYZDAa64faoYebEnRZrdtXpa2btBSwMDZXckw";

// Neutered account at m/84'/0'/0' from that master seed.
export const account84 = {
  "7": "xpub6D3anNhuPFsyitz6c7Kgp1sS3Dcz5CReqh3Pf8CBaBxNy9PYSuKKz4869P2hbxQJccVAKAbfU5xz7VYDBQDcubAPNZ73ADBoxvnMB4PXXYE",
  "9": "xpub6DV3V4L1fEJ6p1sbsLaFVEhRxdQPSYbgUsrD5pxyBoDJiDxSHpTNZ7YwzCgLiWGjLDwMxyPf3S9AvDatNtxADTmag9CFYDfXd8ody7UBfnh"
};

// masterPublic[1] with another SLIP-132 version prefix.
export const master1As = {
  "ypub": "Ypub6bjiQGLXZ4hTWkpjTen2VhXwCASrpQMxLaFJWRzfD6Zprat2TLNGZ9oWbcS2hDfdZVosRaAMjsp3VJ9HctU5Vji3cLQC4oWJdnLvn4Jii6K",
  "zpub": "Zpub6vZyhw1ShkEwN41rJ1ZehndSN8bJm2MTFgmXHptYb6whughFhzXqBDTecpPch8KYy8vgB3kvCYAbNakrLat6HyPeUg6ceiKnuWQaAfEFKh7",
  "vpub": "vpub5SLqN2bLY4WeYJ611uxB3MucxTyFnBhsGy2yEz3ThJbn56sRvxVJbqyAjHbo94Uy77PUJZNZUgMtiGgqAa55xYYaArCWufaqvst82PP9pFZ",
  "tpub": "tpubD6NzVbkrYhZ4Wgf68pWWfTRzdXMoepBvepfiAKtNoE7RvbAbWVfWzQxH1jbkfNk3iJ9zR65Yw6u3B2QZzpkMSTN4y8Lfm1t44HbpZX7efhZ"
};

// masterPublic[2] with the Zpub version 02aa7ed3.
export const master2Zpub = "Zpub6vZyhw1ShkEwPRByK5o5YadMnmsUVr39Yw38fDz7VZHoTkWYxmmBRADoufKjBWRUoUAG5NbXAA7dVaxW1nPVuScV8nDsDrfHBZLp6eCygg6";

// BIP32 test vector 1 xprv with the SLIP-132 yprv and zprv versions.
export const slip132Private = {
  "yprv": "yprvABrGsX5C9jantheLAR8A97LcTCTVsvThwu2FZpdxFtyH2CS4JPYxToNLixTWvGygnuRmFxVEZ18ny3GJ57nPGH8skkt4tbZXKhxuaUFh6jt",
  "zprv": "zprvAWgYBBk7JR8GjzqSzmunMCS7dAbwpYTCs1YUMDXqduMA5JFHZ3iX5s2UkAR6vBdcCYYa1S5o1fVLrKsrnpCQ4WpUd6aVUWP1bS2Yy5DoaKv"
};

// The extended keys scripts/generate-test-data.js used to derive from fixed seeds.
export const generated = {
  "xpub1": "xpub6D8aLzrzMa4KyUxpoqp7gtvCchRLzfzLApCKsnURjJrh7RrmDCkRYfgYQfUq2g7eVn6aCcLAKXS6fbcp1GYa1jvqG1fxhaiMq2V3PxTTmQN",
  "ypub1": "ypub6X9eFyFW6nCGqegpGSiN5xKzRDmHuLpBNG7ZPnt3s57Zcq4nfW5qsgHKUPpCFyQoD3k3wJAV8kAhusuDx9r6n8P1QboAPUetkTmu71v8bfW",
  "zpub1": "zpub6qKUY3s8oMKW81qDYLA1owU4pDXLNwDxs9SUhKch38SRyYa2zmtWQ7D9LGR8bc1UhQUTACu7uD35wTUjXUJLoNeu8k9iTSZHyEiZBTM1TSG",
  "hardenedAccountXpub": "xpub6DEHh42YXj7gdKbP1zxehEzQt47iW2AuUHYsqGaRxtkEGrK3bCYh2bsw1H6WUW26k9TBdQoe6gZ8ydoAP5eGAC2fDJGmFkwXcgv5feY9N7p",
  "desc_xpub": "xpub6CDfqUCidksQ1e17HxEXpXd1A6RPPbkAHdUDCJPHSvW5ou7gZo8ZtTLSDLo4hVDuwaXveuevAnKNism4xXME9xzcRDuwm59c8rWHgpcuVD5",
  "desc_xpub2": "xpub6Cgq8W5wAsoi3CyDcDCCgVCF7UgyYt1pjDDVE4Moq56Aja7PEENWX6C21QMRNysVF5dmAaYA6jbj2neNFocMKmcEjYHhKnEXZkry6HtWYiE",
  "desc_ypub": "ypub6XkVNfvpBnBSVoB3YizsEufoHk6Dr8314nidPUZgbi8nRryjFQbWTT9FmX8YynV95WJWj9udyXVxQDAiv6WswHUMPrUBwZ6AF7zppe84R7y",
  "desc_Ypub": "Ypub6hoBgu4w5JXjwgLxkyhJWEkpdYTGS2s8V23wWc6rMFUR482EDeMbt6yEBWunr3pChnC4E2vJRb1RiweLHT4Y6U3nsgw4YMA8XNHdrZV6K7t",
  "desc_zpub": "zpub6qbttNurRMxugJyZLQYf9D9SYhpgyKBfaZbg91LU8NTp2zPDUcG85JXHsZx47cp734nk4z8T8x7zuZiv1jGixD2PkFYUCEw7qaAvwUAPnSq",
  "desc_Zpub": "Zpub73BfZLd6cZJFsQeCk1XmhtCHPGCpwbCFLzBkx3AcnWq8bPVPoJBcnEP6vLgw74GsuBVqAvhThc5mhm4WQVrWzJgJusJj4wUEmuHLgoiwgd1"
};

// BIP32 test vector 1 seed, with bitcoinjs-lib's native-segwit addresses.
export const hardenedOrigin = {
  "root": "xpub661MyMwAqRbcFiyme9xRZe855HWfYxvTcYoWpX1E8ZW8DGu35DbthdTxz222XRihFsxrdH4BCEe32DBRyKEerW8CUMAB8FDziiNyDG4ecgT",
  "account": "xpub6DEHh42YXj7gdKbP1zxehEzQt47iW2AuUHYsqGaRxtkEGrK3bCYh2bsw1H6WUW26k9TBdQoe6gZ8ydoAP5eGAC2fDJGmFkwXcgv5feY9N7p",
  "receive0": "bc1qap22prhlpzkfrvsnmdfgj0h800ep7ya06ll4zh",
  "receive1": "bc1q3uu43strw0qhu6kuzm554th364c4n9nh7zy6yh",
  "external0": "bc1q7z737v8seg9qdghtj9qpf3q8jte82nynyfq6kc"
};

// bitcoinjs-lib multisig addresses for master seeds 1, 2 and 3 at /0/index.
// `sh(wsh(` / `wsh(` / `sh(` and then multi or sortedmulti, indexes 0 to 4.
export const descriptorMultisig = {
  "sh(wsh(": {
    "multi": [
      "3P658WGsxZYAUoFXuvJXmZHCVMGKFXiKWu",
      "3KamwnU1XeV1UpfVZZmLZQExRrknrn6PqV",
      "33FW238mz4r6TaLKSYXWVWAVjD5rQhSi1M",
      "343HLmoThBYSfivQMKv7caXg1Vj82sNVL7",
      "3EkNQfSvGPTFbtLgzQTKhWc8XFv6ZFJkbi"
    ],
    "sortedmulti": [
      "3P658WGsxZYAUoFXuvJXmZHCVMGKFXiKWu",
      "3KamwnU1XeV1UpfVZZmLZQExRrknrn6PqV",
      "3M7xBustitXHc6TBX39GfFcNHbUT9wsgdv",
      "3B3pNGNwBT8z6mAgfY3jSTc8ufnpiKyFma",
      "3CvCHLb5Gw2tL3fhXykrX7V9ptv6to9BmG"
    ]
  },
  "wsh(": {
    "multi": [
      "bc1qzvy8jvxw0rrqlll4xdugvwt54qcawncjgr4ecq9dc9w6azz6c0nq0ml9xc",
      "bc1qkqtjrxnn972ath5d9ah7w4saak0u8gec5msf4hazjw3pn8pkqunsvhp9jm",
      "bc1qlymzmxgpvwhf38n8vkw74rl40rdykx6qdm5u6mjuvt0l58kc6l6syxkm5l",
      "bc1qvpc0gwt50frsutlanda8jgwshajz7q6m6qaczappvkeduqltk3vskpq7sf",
      "bc1qew5nm20ve3s55u84dpvse45awfpmfyt0xrz347wdh6tpngytvsrq0e7p5y"
    ],
    "sortedmulti": [
      "bc1qzvy8jvxw0rrqlll4xdugvwt54qcawncjgr4ecq9dc9w6azz6c0nq0ml9xc",
      "bc1qkqtjrxnn972ath5d9ah7w4saak0u8gec5msf4hazjw3pn8pkqunsvhp9jm",
      "bc1qedwlnv9cutg0f4zplc7ay4j9hv2xd5fa07hreljnmf7c5w0p0cyq9epntt",
      "bc1qgg6gjvzapsdpaq3yehvyg2m6dw2mp0rj53x58w0tne3m4kumlgmq2w7k8t",
      "bc1qlc4fx96x6hyx3xw2de0vmddwmeklhhxq3t2l9zrc073tlh4hhgsqhtlmv8"
    ]
  },
  "sh(": {
    "multi": [
      "36ntXdTE9U54wD1FoS3g7o3VoT8nhE8QVp",
      "3EogyEwFSckTEQqJaE56rWNcwo9LFoJyLc",
      "3KK2ukRNKCGtn3yWnGURPmvMWbXdAgeEVr",
      "359sq7BxinQnUKA1abRiMsfJU1hVVRMNmQ",
      "3KpAUUrszjdEGZvAqvCWxhZtem4rLf2Ltv"
    ],
    "sortedmulti": [
      "36ntXdTE9U54wD1FoS3g7o3VoT8nhE8QVp",
      "3EogyEwFSckTEQqJaE56rWNcwo9LFoJyLc",
      "32j8JZf3Bz8y3BcLpkGMMZ5ps6BXVShEx1",
      "3B987XUDRL4A6kykZFNgJCgPEy63NVSiJW",
      "3CREbBdkb99bqroE32D86KBUXrFtX7422M"
    ]
  }
};

// bitcoinjs-lib encodings used as the pre-repair Taproot addresses.
export const taprootLiterals = {
  "bip86Internal": "bc1ps007sk3328f9zu5smfrplc5p2kg7760jkx9zee3lq95h4ze3x9zske04gv",
  "untweakedChild": "bc1pszkdmg9fvnwyjkku0593t7a78v8x03d3p7rkvtsvknswhseqmqzq8g2z7e",
  "tweakedChild": "bc1p34w5xzczeel9l8tle39nu763pvhjschtmv7wewxy3qv0c5rgskds7ta5fq"
};
