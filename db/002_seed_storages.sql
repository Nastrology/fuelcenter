-- Default storages from FUEL.MAINTANK / FUEL.DEFAULT_FT in Fuel.gs.txt (same as the old fuSeedStorage_)
INSERT INTO storages (kode, jenis, keterangan, aktif, urut) VALUES
 ('FS11','MAINTANK','Maintank',true,1),('FS12','MAINTANK','Maintank',true,2),('FS13','MAINTANK','Maintank',true,3),
 ('FS14','MAINTANK','Maintank',true,4),('FS15','MAINTANK','Maintank',true,5),
 ('FS10','FS10','Maintank support LV/BUS',true,10)
ON CONFLICT (kode) DO NOTHING;
INSERT INTO storages (kode, jenis, keterangan, aktif, urut)
SELECT k, 'FT', 'Fuel Truck', true, 10 + o FROM unnest(ARRAY['2505','2506','2514','2519','2522','2527','2544','2545','2549','2550','2552','2553','2558','2609','2633','2635','5601','5602','A502','A520','A528','A531','A533','A534']) WITH ORDINALITY AS t(k, o)
ON CONFLICT (kode) DO NOTHING;
